import { CancelledError, TimeoutError, UwqaError } from './errors.js';

export interface RunWithTimeoutOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  label?: string;
}

function abortReasonToError(signal: AbortSignal, fallbackMessage: string): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof UwqaError) return reason;
  if (reason instanceof Error && reason.name !== 'AbortError') return reason;
  return new CancelledError(fallbackMessage);
}

export function throwIfAborted(signal: AbortSignal | undefined, message = 'Operation cancelled'): void {
  if (signal?.aborted === true) {
    throw abortReasonToError(signal, message);
  }
}

export async function runWithTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  options: RunWithTimeoutOptions = {},
): Promise<T> {
  const { timeoutMs, signal, label = 'Operation' } = options;
  throwIfAborted(signal);

  const controller = new AbortController();
  const abortFromParent = (): void => {
    controller.abort(signal?.reason);
  };
  signal?.addEventListener('abort', abortFromParent, { once: true });

  let timer: NodeJS.Timeout | undefined;
  if (timeoutMs !== undefined && timeoutMs > 0) {
    timer = setTimeout(() => {
      controller.abort(new TimeoutError(`${label} timed out after ${timeoutMs}ms`, timeoutMs));
    }, timeoutMs);
    timer.unref();
  }

  const work = fn(controller.signal);
  // The aborted race may win while the work promise settles later; do not surface that rejection.
  work.catch(() => undefined);

  const aborted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      'abort',
      () => {
        reject(abortReasonToError(controller.signal, `${label} cancelled`));
      },
      { once: true },
    );
  });
  aborted.catch(() => undefined);

  try {
    return await Promise.race([work, aborted]);
  } catch (error) {
    if (controller.signal.aborted) {
      throw abortReasonToError(controller.signal, `${label} cancelled`);
    }
    throw error;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortReasonToError(signal, 'Sleep cancelled'));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortReasonToError(signal as AbortSignal, 'Sleep cancelled'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
