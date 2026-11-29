import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ContactService, EMAIL_SUBJECT } from '../assets/js/contact/contact-service.js';

/**
 * A transport double that records the fields it was handed.
 */
class RecordingTransport {
  constructor() {
    /** @type {Record<string, string>[]} */
    this.calls = [];
  }

  async send(fields) {
    this.calls.push(fields);
  }
}

const message = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  message: 'Hello from the contact form.',
  topic: 'speaking',
  subject: 'Workshop in Bengaluru',
};

describe('ContactService.send', () => {
  it('maps the visitor fields onto the reserved Web3Forms names', async () => {
    const transport = new RecordingTransport();

    await new ContactService(transport).send(message, null);

    assert.equal(transport.calls.length, 1);
    assert.deepEqual(transport.calls[0], {
      subject: EMAIL_SUBJECT,
      from_name: 'Ada Lovelace',
      email: 'ada@example.com',
      message: 'Hello from the contact form.',
      topic: 'speaking',
      visitor_subject: 'Workshop in Bengaluru',
    });
  });

  it('omits the captcha field when the token is null', async () => {
    const transport = new RecordingTransport();

    await new ContactService(transport).send(message, null);

    assert.equal('h-captcha-response' in transport.calls[0], false);
  });

  it('forwards the captcha token when one exists', async () => {
    const transport = new RecordingTransport();

    await new ContactService(transport).send(message, 'P0_token');

    assert.equal(transport.calls[0]['h-captcha-response'], 'P0_token');
  });

  it('lets a refusal from the transport reject the submission', async () => {
    const transport = {
      async send() {
        throw new Error('The spam check failed.');
      },
    };

    await assert.rejects(() => new ContactService(transport).send(message, null), {
      message: 'The spam check failed.',
    });
  });
});
