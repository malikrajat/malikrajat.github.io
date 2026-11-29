/*!
 * contact/web3forms-service.js — the one transport that owns the request.
 *
 * Uses fetch and FormData, never HttpClient/XHR. The Content-Type header is
 * deliberately not set: the browser has to write the multipart boundary, and a
 * hand-written header breaks the request.
 *
 * A delivery is a success only when the response is HTTP-successful AND the
 * parsed body says `success: true`. Web3Forms sometimes answers with JSON and
 * sometimes with an HTML error page, so the body is read as text exactly once
 * and both shapes are handled.
 */

import { CONFIG } from './config.js';

/**
 * @typedef {{ success: boolean, message?: string }} Web3FormsResponse
 */

export class Web3FormsService {
  /**
   * @param {Readonly<Record<string, string>>} fields
   * @returns {Promise<void>}
   */
  async send(fields) {
    if (!CONFIG.accessKey) {
      throw new Error('No access key is configured, so the message cannot be posted.');
    }

    const body = new FormData();
    body.set('access_key', CONFIG.accessKey);
    for (const [name, value] of Object.entries(fields)) {
      if (value) body.set(name, value);
    }

    /** @type {Response} */
    let response;
    try {
      response = await fetch(CONFIG.endpoint, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
      });
    } catch {
      throw new Error(
        'Could not reach the mail service. Check your connection and try again, or email me directly.',
      );
    }

    const text = await response.text();
    /** @type {Web3FormsResponse | null} */
    let result = null;
    try {
      result = /** @type {Web3FormsResponse} */ (JSON.parse(text));
    } catch {
      result = null;
    }

    if (!response.ok || result?.success !== true) {
      const htmlMessage =
        /<p class="message">([^<]+)<\/p>/i.exec(text)?.[1]?.trim() ??
        /<h1>([^<]+)<\/h1>/i.exec(text)?.[1]?.trim();
      throw new Error(
        result?.message ??
          htmlMessage ??
          `The mail service refused the message (${response.status}).`,
      );
    }
  }
}
