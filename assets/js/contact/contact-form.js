/*!
 * contact/contact-form.js — the page controller for every contact form on the
 * site: field validation, the honeypot, the explicit hCaptcha widget, the
 * submission status line and the `mailto:` fallback.
 *
 * Everything that talks to Web3Forms lives in Web3FormsService; this file only
 * drives the DOM.
 */

import { CONFIG } from './config.js';
import { ContactService } from './contact-service.js';
import { HCaptchaWidget } from './hcaptcha-widget.js';

const LIMITS = Object.freeze({
  name: 80,
  email: 120,
  subject: 120,
  topic: 60,
  message: 5000,
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const MESSAGES = Object.freeze({
  sent: 'Thank you — your message was sent.',
  captcha:
    'The spam check was not completed. Tick the box under the form and send again, or email ' +
    CONFIG.operatorEmail +
    ' directly.',
  captchaUnavailable:
    'The spam check could not load. You can still send the message; if the mail service refuses ' +
    'it, email ' +
    CONFIG.operatorEmail +
    ' directly.',
  failed: 'The message could not be sent. Please email ' + CONFIG.operatorEmail + ' directly.',
  mailto:
    'Opening your mail app so you can send this message directly to ' + CONFIG.operatorEmail + '.',
});

/**
 * @param {HTMLFormElement} form
 * @param {string} name
 * @returns {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null}
 */
function field(form, name) {
  const element = form.elements.namedItem(name);
  return element && 'value' in element ? element : null;
}

/**
 * Reads the form, copying a rich-text editor into its hidden input first.
 * @param {HTMLFormElement} form
 */
function readMessage(form) {
  const editor = form.querySelector('[data-message-editor]');
  const hidden = field(form, 'message');
  if (editor instanceof HTMLElement && hidden) {
    hidden.value = (editor.innerText || '').trim();
  }

  return {
    name: (field(form, 'name')?.value ?? '').trim(),
    email: (field(form, 'email')?.value ?? '').trim(),
    subject: (field(form, 'subject')?.value ?? '').trim(),
    topic: (field(form, 'topic')?.value ?? '').trim(),
    message: (field(form, 'message')?.value ?? '').trim(),
  };
}

/**
 * @param {{ name: string, email: string, subject: string, topic: string, message: string }} values
 * @returns {{ name: string, message: string } | null}
 */
function validate(values) {
  if (!values.name) return { name: 'name', message: 'Please enter your name.' };
  if (values.name.length > LIMITS.name) {
    return {
      name: 'name',
      message: 'Your name is too long (' + LIMITS.name + ' characters maximum).',
    };
  }
  if (!values.email) return { name: 'email', message: 'Please enter your email address.' };
  if (values.email.length > LIMITS.email) {
    return { name: 'email', message: 'That email address is too long.' };
  }
  if (!EMAIL_PATTERN.test(values.email)) {
    return { name: 'email', message: 'Please enter a valid email address.' };
  }
  if (values.subject.length > LIMITS.subject) {
    return {
      name: 'subject',
      message: 'That subject is too long (' + LIMITS.subject + ' characters maximum).',
    };
  }
  if (values.message.length < 1) return { name: 'message', message: 'Please write a message.' };
  if (values.message.length > LIMITS.message) {
    return {
      name: 'message',
      message: 'Your message is too long (' + LIMITS.message + ' characters maximum).',
    };
  }
  return null;
}

/**
 * @param {HTMLFormElement} form
 * @param {string} text
 * @param {'pending' | 'success' | 'error'} state
 */
function setStatus(form, text, state) {
  const status = form.querySelector('[data-contact-status]');
  if (!status) return;
  status.textContent = text;
  status.dataset.state = state;
}

/** @param {HTMLFormElement} form */
function clearStatus(form) {
  const status = form.querySelector('[data-contact-status]');
  if (!status) return;
  status.textContent = '';
  delete status.dataset.state;
}

/**
 * Keeps one id in a field's `aria-describedby` list, preserving any other ids.
 * @param {Element} element
 * @param {string} id
 * @param {boolean} linked
 */
function setDescribedBy(element, id, linked) {
  const ids = (element.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((value) => value && value !== id);
  if (linked) ids.push(id);
  if (ids.length > 0) element.setAttribute('aria-describedby', ids.join(' '));
  else element.removeAttribute('aria-describedby');
}

/**
 * @param {HTMLFormElement} form
 * @param {string} name
 * @param {boolean} invalid
 */
function markInvalid(form, name, invalid) {
  const element = field(form, name);
  if (!element) return;
  const status = form.querySelector('[data-contact-status]');

  /* Firefox and Safari expose an empty required field as invalid from page
     load, so start at "false" rather than leaving the attribute unset. */
  element.setAttribute('aria-invalid', invalid ? 'true' : 'false');
  if (status?.id) setDescribedBy(element, status.id, invalid);
}

/**
 * Builds a `mailto:` link that carries everything the visitor typed, for the
 * no-key fallback and for visitors without JavaScript.
 * @param {{ name: string, email: string, subject: string, topic: string, message: string }} values
 */
function mailtoHref(values) {
  const body = [
    'Name: ' + values.name,
    'Email: ' + values.email,
    values.subject ? 'Subject: ' + values.subject : '',
    values.topic ? 'Topic: ' + values.topic : '',
    '',
    values.message,
  ]
    .filter((line) => line !== '')
    .join('\n');

  return (
    'mailto:' +
    CONFIG.operatorEmail +
    '?subject=' +
    encodeURIComponent('Contact from rajatmalik.dev') +
    '&body=' +
    encodeURIComponent(body)
  );
}

/** @param {HTMLFormElement} form */
function initCaptcha(form) {
  const container = form.querySelector('[data-hcaptcha]');
  if (!container || !CONFIG.captchaSiteKey) return null;

  const note = form.querySelector('[data-hcaptcha-note]');
  const widget = new HCaptchaWidget({
    sitekey: CONFIG.captchaSiteKey,
    container,
    host: form,
    onFailure: () => {
      if (!note) return;
      note.textContent = MESSAGES.captchaUnavailable;
      note.hidden = false;
    },
  });

  let started = false;
  let observer = null;
  const start = () => {
    if (started) return;
    started = true;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    form.removeEventListener('focusin', start);
    form.removeEventListener('pointerdown', start);
    widget.mount();
  };

  /* hCaptcha pulls in a large SDK plus challenge iframes. Mount it only when
     the widget is near the viewport or the visitor starts interacting with the
     form, never on first paint. */
  form.addEventListener('focusin', start);
  form.addEventListener('pointerdown', start);
  form.addEventListener('submit', start, { capture: true, once: true });
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) start();
      },
      { rootMargin: '400px 0px' },
    );
    observer.observe(container);
  }

  return widget;
}

/** @param {HTMLFormElement} form */
function initForm(form) {
  const button = form.querySelector('[data-contact-submit]');
  const contact = new ContactService();
  const captcha = initCaptcha(form);
  /** @type {string | null} */
  let originalLabel = null;

  /* The status line doubles as the error text a field points at while invalid. */
  const status = form.querySelector('[data-contact-status]');
  if (status && !status.id) status.id = 'contact-form-status';
  form.querySelectorAll('input, select, textarea').forEach((element) => {
    if (!element.hasAttribute('aria-invalid')) element.setAttribute('aria-invalid', 'false');
  });

  form.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof Element && target.getAttribute('aria-invalid') === 'true') {
      markInvalid(form, target.getAttribute('name') ?? '', false);
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    const values = readMessage(form);
    const invalid = validate(values);
    if (invalid) {
      markInvalid(form, invalid.name, true);
      setStatus(form, invalid.message, 'error');
      field(form, invalid.name)?.focus();
      return;
    }

    /* Honeypot: a filled field means a script, not a person. Pretend success
       so the bot learns nothing, and never post. */
    const honeypot = field(form, 'company');
    if (honeypot && honeypot.value.trim() !== '') {
      form.reset();
      captcha?.reset();
      setStatus(form, MESSAGES.sent, 'success');
      return;
    }

    /* No access key configured: fall back to the visitor's mail app rather
       than posting to an endpoint that cannot deliver. */
    if (!CONFIG.accessKey) {
      setStatus(form, MESSAGES.mailto, 'pending');
      window.location.href = mailtoHref(values);
      return;
    }

    form.setAttribute('aria-busy', 'true');
    if (button) {
      originalLabel = originalLabel ?? button.textContent;
      button.disabled = true;
      button.textContent = 'Sending…';
    }
    setStatus(form, 'Sending…', 'pending');

    try {
      await contact.send(values, captcha?.token() ?? null);
      form.reset();
      const editor = form.querySelector('[data-message-editor]');
      if (editor instanceof HTMLElement) editor.innerHTML = '';
      captcha?.reset();
      setStatus(form, MESSAGES.sent, 'success');
    } catch (error) {
      /* The token is single-use, and the visitor has to tick the box again. */
      captcha?.reset();

      const serverMessage = error instanceof Error ? error.message.trim() : '';
      if (/captcha/i.test(serverMessage)) {
        setStatus(form, MESSAGES.captcha, 'error');
      } else if (serverMessage) {
        setStatus(form, serverMessage, 'error');
      } else {
        setStatus(form, MESSAGES.failed, 'error');
      }
      /* Nothing is reset: the visitor keeps everything they typed. */
    } finally {
      form.removeAttribute('aria-busy');
      if (button) {
        button.disabled = false;
        button.textContent = originalLabel ?? 'Send message';
      }
    }
  });
}

function init() {
  document.querySelectorAll('form[data-contact-form]').forEach((form) => {
    if (form instanceof HTMLFormElement) initForm(form);
  });
}

init();
