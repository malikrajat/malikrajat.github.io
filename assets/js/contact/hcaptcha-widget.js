/*!
 * contact/hcaptcha-widget.js — explicit hCaptcha rendering.
 *
 * Web3Forms' zero-config client script is deliberately not used: it hides the
 * load state, cannot be reset by the page, and makes a failed load invisible.
 * Here the script is inserted once from the bundle, the SDK is resolved only
 * from its documented `onload` global (its `load` event can fire before the
 * SDK is usable), the widget is rendered explicitly, and every failure is
 * surfaced. The token is optional: the endpoint, not the page, decides whether
 * a message may be delivered.
 */

const SCRIPT_ID = 'hcaptcha-api';
const GLOBAL_ONLOAD = '__rmHcaptchaOnLoad';
const SCRIPT_SRC =
  'https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&onload=' + GLOBAL_ONLOAD;
const LOAD_TIMEOUT_MS = 20000;

/** @type {Promise<object> | null} */
let loadPromise = null;

/**
 * A tiny readable signal: call it to read, call `.set()` to write.
 * @template T
 * @param {T} initial
 */
export function createSignal(initial) {
  let value = initial;
  /** @type {Set<(value: T) => void>} */
  const listeners = new Set();

  const read = () => value;
  read.set = (next) => {
    if (Object.is(next, value)) return;
    value = next;
    listeners.forEach((listener) => listener(value));
  };
  read.subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return read;
}

/**
 * Loads the hCaptcha SDK once and resolves only when `window.hcaptcha.render`
 * is usable. Rejects on a real script error or when the SDK never appears.
 * @returns {Promise<{ render: Function, reset: Function }>}
 */
export function loadHcaptcha() {
  if (window.hcaptcha && typeof window.hcaptcha.render === 'function') {
    return Promise.resolve(window.hcaptcha);
  }
  if (loadPromise) return loadPromise;

  loadPromise = new Promise((resolve, reject) => {
    let settled = false;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;

    const finish = (/** @type {Error | null} */ error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (error) {
        loadPromise = null;
        reject(error);
      } else {
        resolve(window.hcaptcha);
      }
    };

    window[GLOBAL_ONLOAD] = () => {
      if (window.hcaptcha && typeof window.hcaptcha.render === 'function') {
        finish(null);
      } else {
        finish(new Error('The hCaptcha script loaded without a usable SDK.'));
      }
    };

    let script = document.getElementById(SCRIPT_ID);
    if (!script) {
      script = document.createElement('script');
      script.id = SCRIPT_ID;
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      script.addEventListener('error', () => {
        finish(new Error('The hCaptcha script failed to load.'));
      });
      document.head.append(script);
    }

    timer = setTimeout(() => {
      finish(new Error('The hCaptcha script did not finish loading.'));
    }, LOAD_TIMEOUT_MS);
  });

  return loadPromise;
}

/**
 * Picks the widget theme from the page as it actually renders: an explicit
 * `data-theme`, then the nearest painted background around the host, then the
 * operating-system preference. The site has no theme switch, and its form
 * panels are light, so reading the surface avoids a dark widget on white.
 * @param {Element | null} host
 * @returns {'light' | 'dark'}
 */
export function resolveTheme(host) {
  const explicit = document.documentElement.dataset.theme;
  if (explicit === 'dark' || explicit === 'light') return explicit;

  /** @type {Element | null} */
  let node = host;
  while (node && node !== document.documentElement) {
    const background = getComputedStyle(node).backgroundColor;
    const parts = /rgba?\(([^)]+)\)/.exec(background);
    if (parts) {
      const [red, green, blue, alpha = '1'] = parts[1].split(',').map((part) => Number(part));
      if (Number(alpha) > 0.5) {
        const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
        return luminance > 140 ? 'light' : 'dark';
      }
    }
    node = node.parentElement;
  }

  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export class HCaptchaWidget {
  /**
   * @param {object} options
   * @param {string} options.sitekey
   * @param {Element} options.container element the widget is rendered into
   * @param {Element} [options.host] element that carries `data-captcha-ready`
   * @param {(error: Error) => void} [options.onFailure]
   */
  constructor({ sitekey, container, host = container, onFailure }) {
    this.sitekey = sitekey;
    this.container = container;
    this.host = host;
    this.onFailure = onFailure;
    this.widgetId = null;
    /** @type {ReturnType<typeof createSignal<string | null>>} */
    this.token = createSignal(null);
  }

  get mounted() {
    return this.widgetId !== null;
  }

  /**
   * Renders the widget. Never throws: a failure is reported through
   * `data-captcha-ready="failed"` and the onFailure callback, and the form
   * stays usable because the token is optional.
   */
  async mount() {
    this.host.dataset.captchaReady = 'false';
    try {
      const hcaptcha = await loadHcaptcha();
      this.widgetId = hcaptcha.render(this.container, {
        sitekey: this.sitekey,
        theme: resolveTheme(this.host),
        size: matchMedia('(min-width: 420px)').matches ? 'normal' : 'compact',
        callback: (/** @type {string} */ token) => this.token.set(token),
        'expired-callback': () => this.token.set(null),
        'error-callback': () => {
          this.token.set(null);
          this.onFailure?.(new Error('The hCaptcha challenge reported an error.'));
        },
      });
      this.host.dataset.captchaReady = 'true';
      this.container.dataset.captchaReady = 'true';
    } catch (error) {
      this.host.dataset.captchaReady = 'failed';
      this.container.dataset.captchaReady = 'failed';
      this.onFailure?.(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** Clears the token and resets the widget. hCaptcha tokens are single-use. */
  reset() {
    this.token.set(null);
    const hcaptcha = window.hcaptcha;
    if (!hcaptcha || typeof hcaptcha.reset !== 'function') return;
    try {
      if (this.widgetId === null) hcaptcha.reset();
      else hcaptcha.reset(this.widgetId);
    } catch {
      /* A widget that cannot reset must not break the submit flow. */
    }
  }
}
