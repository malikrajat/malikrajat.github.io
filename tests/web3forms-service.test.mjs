import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { CONFIG } from '../assets/js/contact/config.js';
import { Web3FormsService } from '../assets/js/contact/web3forms-service.js';

const originalFetch = globalThis.fetch;

/**
 * Replaces fetch and records every call.
 * @param {() => Response | Promise<Response>} respond
 * @returns {{ url: string, init: RequestInit }[]}
 */
function stubFetch(respond) {
  /** @type {{ url: string, init: RequestInit }[]} */
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init: /** @type {RequestInit} */ (init) });
    return respond();
  };
  return calls;
}

const service = new Web3FormsService();

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('Web3FormsService.send', () => {
  it('resolves when the response is HTTP-successful and the body says success: true', async () => {
    stubFetch(
      () => new Response(JSON.stringify({ success: true, message: 'ok' }), { status: 200 }),
    );

    await assert.doesNotReject(() => service.send({ message: 'hello' }));
  });

  it('rejects with the server message for a JSON refusal', async () => {
    stubFetch(
      () =>
        new Response(JSON.stringify({ success: false, message: 'Invalid access key' }), {
          status: 200,
        }),
    );

    await assert.rejects(() => service.send({ message: 'hello' }), {
      message: 'Invalid access key',
    });
  });

  it('rejects a non-JSON 5xx with the message parsed from the HTML page', async () => {
    stubFetch(
      () =>
        new Response('<html><body><h1>Internal Server Error</h1></body></html>', { status: 500 }),
    );

    await assert.rejects(() => service.send({ message: 'hello' }), {
      message: 'Internal Server Error',
    });
  });

  it('rejects a 200 HTML page that is not the success object', async () => {
    stubFetch(
      () =>
        new Response('<html><body><p class="message">This form is disabled.</p></body></html>', {
          status: 200,
        }),
    );

    await assert.rejects(() => service.send({ message: 'hello' }), {
      message: 'This form is disabled.',
    });
  });

  it('falls back to the status message when neither JSON nor a known HTML node is present', async () => {
    stubFetch(() => new Response('Service Unavailable', { status: 503 }));

    await assert.rejects(() => service.send({ message: 'hello' }), {
      message: 'The mail service refused the message (503).',
    });
  });

  it('rejects with the "could not reach" message when the network fails', async () => {
    stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));

    await assert.rejects(() => service.send({ message: 'hello' }), {
      message:
        'Could not reach the mail service. Check your connection and try again, or email me directly.',
    });
  });

  it('posts FormData with the access key and no Content-Type header', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify({ success: true }), { status: 200 }));

    await service.send({ from_name: 'Ada', message: 'hello' });

    assert.equal(calls.length, 1);
    const [{ url, init }] = calls;
    assert.equal(url, CONFIG.endpoint);
    assert.equal(init.method, 'POST');
    assert.ok(init.body instanceof FormData, 'the body must be FormData');

    const body = /** @type {FormData} */ (init.body);
    assert.equal(body.get('access_key'), CONFIG.accessKey);
    assert.equal(body.get('from_name'), 'Ada');
    assert.equal(body.get('message'), 'hello');

    const headers = new Headers(init.headers);
    assert.equal(headers.has('content-type'), false);
    assert.equal(headers.get('accept'), 'application/json');
  });

  it('skips empty optional fields instead of sending blank values', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify({ success: true }), { status: 200 }));

    await service.send({ from_name: 'Ada', email: '', topic: 'speaking' });

    const body = /** @type {FormData} */ (calls[0].init.body);
    assert.equal(body.has('email'), false);
    assert.equal(body.get('topic'), 'speaking');
  });
});
