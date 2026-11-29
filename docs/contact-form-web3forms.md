# How the contact form delivers email (Web3Forms + hCaptcha)

## TL;DR

GitHub Pages serves files only — it cannot send mail. The contact form therefore posts to
**Web3Forms**, a form-to-email relay, from the visitor's browser. hCaptcha is the spam check
Web3Forms' free plan requires; the widget is rendered explicitly by the page so a failed load is
visible and the challenge can be reset. There is no backend, no second transport and no build step.

```
visitor ──POST multipart──► api.web3forms.com/submit ──email──► the inbox on the access key
        (fetch + FormData)        (Web3Forms)                   (configured in the dashboard)
```

## Where it is configured

One place only: [`assets/js/contact/config.js`](../assets/js/contact/config.js).

```js
export const CONFIG = Object.freeze({
  endpoint: 'https://api.web3forms.com/submit',
  accessKey: '…',        // created in the Web3Forms dashboard
  captchaSiteKey: '…',   // Web3Forms' public free-plan hCaptcha key
  operatorEmail: 'contact@rajatmalik.dev',
});
```

This site has no bundler, no environment file and no build step, so the configuration that reaches
the browser is a committed module. A generator that wrote a gitignored file from `.env` would leave
the published site without a key, which is the failure mode that matters most here. Web3Forms
access keys are public by design — the browser sends them with every submission — so committing
this file exposes nothing that the network panel does not show anyway.

**Which inbox?** The key is created for one inbox in the Web3Forms account. The repository cannot
reveal or change it; log in at <https://web3forms.com> and open the form to see the recipient.
If the page says the message was sent but no mail arrives, that dashboard address is the first
thing to check (see [Troubleshooting](#troubleshooting)).

Rotate the key in the dashboard if the form is ever abused, then update this file — and nothing
else.

## The modules

| File | Responsibility |
| --- | --- |
| `assets/js/contact/config.js` | The single configuration object. |
| `assets/js/contact/web3forms-service.js` | Owns the request. `fetch` + `FormData`, strict `success === true`. |
| `assets/js/contact/contact-service.js` | Maps the visitor's fields onto Web3Forms' reserved names. |
| `assets/js/contact/hcaptcha-widget.js` | Loads and renders hCaptcha explicitly; exposes the token signal and `reset()`. |
| `assets/js/contact/contact-form.js` | Page controller: validation, honeypot, submit flow, status line, `mailto:` fallback. |
| `assets/css/contact-form.css` | The only new UI: the widget, the status line and the honeypot. |

Both `contact.html` and the home page's contact section load the same module, so there is exactly
one transport on the site.

## The transport contract

`Web3FormsService.send()`:

- builds a `FormData` body, sets `access_key` first, and skips empty fields;
- sends `POST` to `CONFIG.endpoint` with `Accept: application/json` and **no `Content-Type`** —
  the browser has to write the multipart boundary, and setting it by hand breaks the request;
- reads the response **once** as text, then tries `JSON.parse`, because Web3Forms sometimes answers
  with JSON and sometimes with an HTML error page;
- treats a delivery as successful only when the response is HTTP-successful **and**
  `result.success === true`. A 200 page that is not Web3Forms' success object is a refusal;
- surfaces the server's own wording when it can: `result.message` first, then the
  `<p class="message">` or `<h1>` text from an HTML refusal, then
  `The mail service refused the message (<status>).`;
- turns a `fetch` rejection into
  *"Could not reach the mail service. Check your connection and try again, or email me directly."*

`ContactService.send(message, token)` maps:

| Web3Forms field | Value |
| --- | --- |
| `subject` | `New message from Portfolio` (fixed) |
| `from_name` | the visitor's name — sender name on the notification |
| `email` | the visitor's email — Web3Forms uses this as **Reply-To** |
| `message` | the visitor's message |
| `topic` | the selected enquiry type (extra field, forwarded into the body) |
| `visitor_subject` | the page's existing "Subject" input (extra field, forwarded into the body) |
| `h-captcha-response` | the hCaptcha token, **only when a token exists** |

The token is not a client-side gate: the form submits with `null` when no token exists, and the
endpoint decides whether the message may be delivered.

## hCaptcha: explicit, optional, resettable

- `https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&onload=<global>` is inserted
  once from the module. The promise resolves **only** from the documented `onload` global; the
  script's own `load` event can fire before the SDK is usable.
- `hcaptcha.render()` is called with the configured site key, the page's current theme (read from
  the nearest painted background, then `prefers-color-scheme`) and
  `size: matchMedia('(min-width: 420px)').matches ? 'normal' : 'compact'`.
- The token is a signal; `reset()` clears it and resets the widget. Every attempt resets it,
  because hCaptcha tokens are single-use.
- After `hcaptcha.render()` returns, the host carries `data-captcha-ready="true"`. `"false"` means
  not mounted yet, `"failed"` means the script or the render failed — the form stays submittable and
  a visible note points at the direct email address.

## Submit flow

1. Validate name, email and message (required, email shape, sensible maximum lengths). Native
   `required`/`type=email` still guards visitors without JavaScript.
2. If the hidden honeypot (`name="company"`) has a value, pretend success, reset, and never post.
3. Show `Sending…` and disable the button.
4. `ContactService.send(message, captcha?.token() ?? null)`.
5. Success: reset the form and the captcha, show *"Thank you — your message was sent."*
6. Failure: reset the captcha (a token is single-use), keep everything the visitor typed, and show
   - the captcha wording when the message matches `/captcha/i`,
   - otherwise the server's own wording,
   - otherwise *"The message could not be sent…"* plus the direct email address.

The status line is `<p role="status" aria-live="polite">`; every field has a real `<label>`; focus
is visible.

## No JavaScript

Each form keeps `action="mailto:contact@rajatmalik.dev…"` and `method="post"`, plus a `<noscript>`
note and a prominent direct email link, so a visitor without JavaScript can still reach the inbox.
The module also falls back to `mailto:` if `CONFIG.accessKey` is empty.

## Content-Security-Policy

GitHub Pages cannot send response headers, so the policy ships as a `<meta http-equiv>` on
`contact.html`. It keeps Google Tag Manager and Google Fonts working and adds:

- `script-src https://js.hcaptcha.com https://*.hcaptcha.com`
- `frame-src https://hcaptcha.com https://*.hcaptcha.com https://*.hcaptcha.net`
- `connect-src https://api.web3forms.com https://hcaptcha.com https://*.hcaptcha.com https://*.hcaptcha.net`
- `img-src https://*.hcaptcha.com https://*.hcaptcha.net`

Because Tag Manager injects inline scripts, the policy necessarily contains `'unsafe-inline'` and
`'unsafe-eval'` for `script-src`; it still blocks unlisted hosts. If Tag Manager gains a tag that
loads a new origin, add that origin to the policy — the form itself needs nothing more.

## Checks

```powershell
npm test              # unit tests for the transport and the field mapping
npm run lint          # every JavaScript file parses
npm run audit         # syntax + config/transport/CSP/reference checks
npm run format:check  # prettier over the contact modules, tests and tools
```

`npm test` needs Node 24+ and no dependencies beyond `node:test`. `format`/`format:check` use the
single dev dependency (`prettier`).

## Deployment

The site is published from the `main` branch of `malikrajat/malikrajat.github.io` by GitHub Pages
(and mirrored to GitLab by a workflow). Verify the deployment, not a local file:

```powershell
curl.exe -sI https://rajatmalik.dev/contact.html   # last-modified / cache headers
curl.exe -s https://rajatmalik.dev/contact.html | Select-String "web3forms|hcaptcha"
```

Then submit the real form with the captcha solved and confirm in the network panel:
`POST https://api.web3forms.com/submit`, `multipart/form-data`, HTTP 200 and a JSON body with
`"success": true`.

## Troubleshooting

- **API says `success: true` but no email arrives.** The bug is in the Web3Forms account, not the
  code. Check the form's recipient address in the dashboard (the key belongs to one inbox), check
  Promotions/Spam, and check whether the address is on Web3Forms' suppression list after a bounce.
  Only Web3Forms support can clear a suppression.
- **403 "This method is not allowed", with a message about server IPs.** The request came from a
  server (curl, a script), not a browser. Web3Forms' free plan accepts browser submissions only.
- **"The spam check was not completed."** hCaptcha refused the token; tick the box again. The form
  is intentionally not gated on the token, so the message is still sent to the endpoint and the
  endpoint decides.
- **CSP violation for `js.hcaptcha.com`.** The meta policy above is missing or was edited; restore
  the four directives listed under [Content-Security-Policy](#content-security-policy).
