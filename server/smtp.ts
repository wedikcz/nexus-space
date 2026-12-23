import net from 'node:net';
import tls from 'node:tls';

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  timeoutMs: number;
}

export interface SmtpSendResult {
  sent: boolean;
  error?: string;
}

/**
 * Removes CR/LF/NUL characters to prevent SMTP command or header injection.
 */
export function sanitizeSmtpHeader(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

/**
 * Escapes leading dots in message body per RFC 5321 Section 4.5.2 (dot-stuffing).
 */
export function dotStuffSmtpBody(body: string): string {
  return body
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

export function getSmtpConfigFromEnv(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim() || '';
  if (!host) return null;
  const rawPort = Number(process.env.SMTP_PORT || '587');
  const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? Math.floor(rawPort) : 587;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === 'true' || secureEnv === '1' || port === 465;
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS || '';
  const from =
    sanitizeSmtpHeader(process.env.SMTP_FROM || process.env.OTP_FROM_EMAIL || '') ||
    (user ? sanitizeSmtpHeader(user) : 'noreply@localhost');
  return {
    host,
    port,
    secure,
    user,
    pass,
    from,
    timeoutMs: 10_000,
  };
}

class SmtpLineReader {
  private buffer = '';
  private socket: net.Socket | tls.TLSSocket;
  private waiters: Array<{
    resolve: (res: { code: number; lines: string[] }) => void;
    reject: (err: Error) => void;
  }> = [];
  private lines: string[] = [];
  private closedError: Error | null = null;

  constructor(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    this.attach(socket);
  }

  public replaceSocket(nextSocket: net.Socket | tls.TLSSocket) {
    this.socket.removeAllListeners('data');
    this.socket.removeAllListeners('error');
    this.socket.removeAllListeners('close');
    this.socket = nextSocket;
    this.buffer = '';
    this.lines = [];
    this.attach(nextSocket);
  }

  private attach(sock: net.Socket | tls.TLSSocket) {
    sock.setEncoding('utf8');
    sock.on('data', (chunk: string) => this.onData(chunk));
    sock.on('error', (err) => this.failAll(err));
    sock.on('close', () => this.failAll(new Error('SMTP connection closed')));
  }

  private failAll(err: Error) {
    if (this.closedError) return;
    this.closedError = err;
    while (this.waiters.length > 0) {
      this.waiters.shift()!.reject(err);
    }
  }

  private onData(chunk: string) {
    this.buffer += chunk;
    let idx = this.buffer.indexOf('\n');
    while (idx !== -1) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      if (line.length > 0) {
        this.lines.push(line);
        // End of SMTP multi-line response has a space after 3-digit status code (e.g. "250 OK")
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          const code = Number(line.slice(0, 3));
          const collected = this.lines.splice(0, this.lines.length);
          const waiter = this.waiters.shift();
          if (waiter) {
            waiter.resolve({ code, lines: collected });
          }
        }
      }
      idx = this.buffer.indexOf('\n');
    }
  }

  public readResponse(): Promise<{ code: number; lines: string[] }> {
    if (this.closedError) return Promise.reject(this.closedError);
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  public async sendCommand(cmd: string, expectedCodes: number[]): Promise<{ code: number; lines: string[] }> {
    this.socket.write(`${cmd}\r\n`);
    const resp = await this.readResponse();
    if (!expectedCodes.includes(resp.code)) {
      throw new Error(`SMTP error ${resp.code}`);
    }
    return resp;
  }
}

function extractBareEmail(address: string): string {
  const match = address.match(/<([^<>]+)>/);
  return sanitizeSmtpHeader(match ? match[1] : address).replace(/[<>]/g, '');
}

/**
 * Pure Node.js SMTP delivery supporting SSL (465), STARTTLS (587), AUTH PLAIN/LOGIN.
 * Zero external dependencies; reads credentials exclusively from server environment.
 */
export async function sendMailViaSmtp(params: {
  to: string;
  subject: string;
  text: string;
  config?: SmtpConfig | null;
}): Promise<SmtpSendResult> {
  const cfg = params.config === undefined ? getSmtpConfigFromEnv() : params.config;
  if (!cfg) {
    return { sent: false, error: 'SMTP_NOT_CONFIGURED' };
  }

  const safeTo = extractBareEmail(params.to);
  const safeFromHeader = sanitizeSmtpHeader(cfg.from);
  const safeFromEnvelope = extractBareEmail(cfg.from);
  const safeSubject = sanitizeSmtpHeader(params.subject);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(safeTo)) {
    return { sent: false, error: 'INVALID_RECIPIENT' };
  }

  let socket: net.Socket | tls.TLSSocket | null = null;
  let timer: NodeJS.Timeout | null = null;

  try {
    const connectPromise = new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const sock = cfg.secure
        ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: true })
        : net.connect({ host: cfg.host, port: cfg.port });
      const ev = cfg.secure ? 'secureConnect' : 'connect';
      sock.once(ev, () => resolve(sock));
      sock.once('error', reject);
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('SMTP timeout')), cfg.timeoutMs);
    });

    socket = await Promise.race([connectPromise, timeoutPromise]);
    const reader = new SmtpLineReader(socket);

    const greeting = await reader.readResponse();
    if (greeting.code !== 220) {
      throw new Error(`Unexpected greeting ${greeting.code}`);
    }

    const ehloResp = await reader.sendCommand('EHLO nexus-x.local', [250]);
    const supportsStartTls = ehloResp.lines.some((l) => /STARTTLS/i.test(l));

    if (!cfg.secure && supportsStartTls) {
      await reader.sendCommand('STARTTLS', [220]);
      const rawSocket = socket as net.Socket;
      const tlsSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
        const upgraded = tls.connect({
          socket: rawSocket,
          servername: cfg.host,
          rejectUnauthorized: true,
        });
        upgraded.once('secureConnect', () => resolve(upgraded));
        upgraded.once('error', reject);
      });
      socket = tlsSocket;
      reader.replaceSocket(tlsSocket);
      await reader.sendCommand('EHLO nexus-x.local', [250]);
    }

    if (cfg.user && cfg.pass) {
      const plainToken = Buffer.from(`\0${cfg.user}\0${cfg.pass}`, 'utf8').toString('base64');
      try {
        await reader.sendCommand(`AUTH PLAIN ${plainToken}`, [235]);
      } catch {
        await reader.sendCommand('AUTH LOGIN', [334]);
        await reader.sendCommand(Buffer.from(cfg.user, 'utf8').toString('base64'), [334]);
        await reader.sendCommand(Buffer.from(cfg.pass, 'utf8').toString('base64'), [235]);
      }
    }

    await reader.sendCommand(`MAIL FROM:<${safeFromEnvelope}>`, [250]);
    await reader.sendCommand(`RCPT TO:<${safeTo}>`, [250, 251]);
    await reader.sendCommand('DATA', [354]);

    const encodedSubject = `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`;
    const dateHeader = new Date().toUTCString();
    const message = [
      `From: ${safeFromHeader}`,
      `To: <${safeTo}>`,
      `Subject: ${encodedSubject}`,
      `Date: ${dateHeader}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      dotStuffSmtpBody(params.text),
      '.',
    ].join('\r\n');

    socket.write(`${message}\r\n`);
    const dataResp = await reader.readResponse();
    if (dataResp.code !== 250) {
      throw new Error(`DATA rejected ${dataResp.code}`);
    }

    try {
      await reader.sendCommand('QUIT', [221]);
    } catch {
      // Ignore post-DATA QUIT close race
    }
    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'SMTP_SEND_FAILED',
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (socket) {
      try {
        socket.end();
        socket.destroy();
      } catch {
        // ignore
      }
    }
  }
}

export interface SmtpProbeResult {
  configured: boolean;
  reachable: boolean;
  host: string;
  port: number;
  secure: boolean;
  supportsStartTls: boolean;
  latencyMs: number;
  banner: string;
  error?: string;
}

/**
 * Performs a non-destructive TCP/TLS handshake, reads the 220 banner, sends EHLO and QUIT.
 */
export async function probeSmtpConnection(
  customConfig?: SmtpConfig | null
): Promise<SmtpProbeResult> {
  const cfg = customConfig === undefined ? getSmtpConfigFromEnv() : customConfig;
  if (!cfg) {
    return {
      configured: false,
      reachable: false,
      host: '',
      port: 587,
      secure: false,
      supportsStartTls: false,
      latencyMs: 0,
      banner: '',
      error: 'SMTP není nakonfigurováno (chybí SMTP_HOST). OTP běží v lokálním režimu.',
    };
  }

  const started = Date.now();
  let socket: net.Socket | tls.TLSSocket | null = null;
  let timer: NodeJS.Timeout | null = null;

  try {
    const connectPromise = new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
      const sock = cfg.secure
        ? tls.connect({
            host: cfg.host,
            port: cfg.port,
            servername: cfg.host,
            rejectUnauthorized: true,
          })
        : net.connect({ host: cfg.host, port: cfg.port });
      const ev = cfg.secure ? 'secureConnect' : 'connect';
      sock.once(ev, () => resolve(sock));
      sock.once('error', reject);
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('SMTP timeout (4 s)')), 4000);
    });

    socket = await Promise.race([connectPromise, timeoutPromise]);
    const reader = new SmtpLineReader(socket);
    const greeting = await reader.readResponse();
    const ehlo = await reader.sendCommand('EHLO nexus-diag.local', [250]);
    const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));
    try {
      await reader.sendCommand('QUIT', [221]);
    } catch {
      // ignore close race
    }
    return {
      configured: true,
      reachable: greeting.code === 220,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      supportsStartTls,
      latencyMs: Math.max(1, Date.now() - started),
      banner: greeting.lines[0]?.slice(0, 120) || '220 Ready',
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      supportsStartTls: false,
      latencyMs: Math.max(1, Date.now() - started),
      banner: '',
      error: err instanceof Error ? err.message : 'SMTP spojení selhalo.',
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (socket) {
      try {
        socket.end();
        socket.destroy();
      } catch {
        // ignore
      }
    }
  }
}

