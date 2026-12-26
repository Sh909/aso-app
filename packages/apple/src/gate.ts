/** Error HTTP de Apple, con el código para distinguir los límites de velocidad del resto. */
export class AppleHttpError extends Error {
  readonly status: number;
  constructor(status: number, host: string) {
    super(`${host} respondió HTTP ${status}`);
    this.name = "AppleHttpError";
    this.status = status;
  }
}

/** La fuente está en pausa por exceso de peticiones. */
export class RateLimitedError extends Error {
  readonly until: number;
  constructor(host: string, until: number) {
    super(`${host} está en pausa por límite de peticiones hasta las ${new Date(until).toLocaleTimeString("es-ES")}`);
    this.name = "RateLimitedError";
    this.until = until;
  }
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export const START_PER_MINUTE = 20;
export const MIN_PER_MINUTE = 5;
export const PAUSE_MS = 5 * 60_000;

/**
 * Control de velocidad de un servidor de Apple: una petición cada vez y separadas en el tiempo.
 * Ante un 403 o 429 reduce el ritmo a la mitad y rechaza todo durante cinco minutos.
 */
export class Gate {
  readonly host: string;
  perMinute = START_PER_MINUTE;
  pausedUntil = 0;
  #nextAt = 0;
  #tail: Promise<unknown> = Promise.resolve();
  #clock: Clock;

  constructor(host: string, clock: Clock = realClock) {
    this.host = host;
    this.#clock = clock;
  }

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(() => this.#runNext(task));
    this.#tail = result.catch(() => undefined);
    return result;
  }

  async #runNext<T>(task: () => Promise<T>): Promise<T> {
    if (this.#clock.now() < this.pausedUntil) throw new RateLimitedError(this.host, this.pausedUntil);
    const wait = this.#nextAt - this.#clock.now();
    if (wait > 0) await this.#clock.sleep(wait);
    this.#nextAt = this.#clock.now() + 60_000 / this.perMinute;
    try {
      return await task();
    } catch (error) {
      if (error instanceof AppleHttpError && (error.status === 403 || error.status === 429)) {
        this.perMinute = Math.max(MIN_PER_MINUTE, this.perMinute / 2);
        this.pausedUntil = this.#clock.now() + PAUSE_MS;
        throw new RateLimitedError(this.host, this.pausedUntil);
      }
      throw error;
    }
  }
}

const gates = new Map<string, Gate>();

const USER_AGENT = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";

/** Descarga una URL de Apple respetando el ritmo de su servidor. */
export function fetchApple(url: string, headers: Record<string, string> = {}): Promise<string> {
  const { host } = new URL(url);
  let gate = gates.get(host);
  if (!gate) gates.set(host, (gate = new Gate(host)));
  return gate.run(async () => {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, ...headers },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new AppleHttpError(response.status, host);
    return response.text();
  });
}
