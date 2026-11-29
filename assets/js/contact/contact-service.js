/*!
 * contact/contact-service.js — maps the visitor's fields onto Web3Forms'
 * reserved names. It owns no transport of its own; every request goes through
 * the injected Web3FormsService.
 */

import { Web3FormsService } from './web3forms-service.js';

/**
 * @typedef {object} ContactMessage
 * @property {string} name
 * @property {string} email
 * @property {string} message
 * @property {string} [topic]
 * @property {string} [subject]
 */

/** Fixed notification subject. The visitor's own subject travels in the body. */
export const EMAIL_SUBJECT = 'New message from Portfolio';

export class ContactService {
  /** @param {Web3FormsService} [transport] */
  constructor(transport = new Web3FormsService()) {
    this.transport = transport;
  }

  /**
   * @param {ContactMessage} message
   * @param {string | null} [token] hCaptcha token; omitted entirely when absent.
   * @returns {Promise<void>}
   */
  async send(message, token = null) {
    /** @type {Record<string, string>} */
    const fields = {
      subject: EMAIL_SUBJECT,
      from_name: message.name,
      email: message.email,
      message: message.message,
      topic: message.topic ?? '',
    };

    /* Not a reserved name: Web3Forms forwards extra fields into the email
       body. Keeps the page's existing "Subject" input meaningful. */
    if (message.subject) fields.visitor_subject = message.subject;

    /* The token is not a client-side gate. It is forwarded when it exists and
       the endpoint decides whether the message may be delivered. */
    if (token) fields['h-captcha-response'] = token;

    return this.transport.send(fields);
  }
}
