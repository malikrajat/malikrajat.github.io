/*!
 * contact/config.js — the single place where contact-form delivery is configured.
 *
 * The site is hand-written static HTML served straight from GitHub Pages: there
 * is no bundler, no environment file and no build step, so this module is the
 * deployed configuration. A build-time generator that writes a gitignored file
 * would leave the published site without a key, which is why the values live
 * here instead. Nothing else in the repository may repeat them.
 *
 * Web3Forms access keys are public by design — they are submitted by the
 * browser in the same request that carries the message — so committing this
 * file does not leak a secret. Rotate the key in the Web3Forms dashboard if it
 * is ever abused.
 */

export const CONFIG = Object.freeze({
  /** Web3Forms' form-to-email endpoint. Never invent a second transport. */
  endpoint: 'https://api.web3forms.com/submit',

  /**
   * Access key for the form's inbox. Created in the Web3Forms dashboard; the
   * dashboard is the only place that reveals which inbox it delivers to.
   * Leave empty to disable posting and fall back to the visitor's mail app.
   */
  accessKey: '73a72ab0-ec79-4366-9217-690831de11a4',

  /** Web3Forms' public free-plan hCaptcha site key. */
  captchaSiteKey: '50b2fe65-b00b-4b9e-ad62-3ba471098be2',

  /** Where visitors are sent when the form cannot deliver the message. */
  operatorEmail: 'contact@rajatmalik.dev',
});
