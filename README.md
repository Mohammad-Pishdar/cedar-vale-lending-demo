# Cedar Vale Lending Lab

Cedar Vale is a fictional lender for software testing practice. All amounts, dates, checks and decisions are invented. There is no financial service, loan offer, transaction, email delivery or credit check. Never use personal or financial information.

## Try the page

[Open the connected lab](https://cedar-vale-lending-lab.mohpish-eurusd-lab.workers.dev/) and choose **Use sample details**. Review the fictional budget, tick the declaration and request an electronic quote. Explore the repayment schedule or download a printable HTML copy. Tick both confirmations to request a simulated decision. Reload to start again.

| Change to the sample               | Expected result                                        |
| ---------------------------------- | ------------------------------------------------------ |
| Keep the sample profile            | Conditional pre-approval with three outstanding checks |
| Choose self-employed               | Manual review of income history                        |
| Set monthly income to 3,600        | Manual review of the remaining budget                  |
| Set monthly income to 3,000        | Repayment outside the fictional budget                 |
| Set the loan term to 36 months     | Lower regular payments and a different total           |
| Leave either confirmation unticked | No submission                                          |
| Withdraw an open application       | A closed outcome                                       |

Use whole Australian dollars. The training range is $2,000 to $50,000 in $100 steps. Terms are 12, 24, 36, 48 or 60 months. The simulated clock starts on 1 May 2028 and quotes expire after 14 days.

The static page processes the form in browser memory. It has no analytics, external assets or storage. An optional download stays on your device. The hosting provider receives ordinary page requests and may log connection metadata. Use a current browser and an address ending in `@example.test`.

## Connected practice service

Use [the connected lab](https://cedar-vale-lending-lab.mohpish-eurusd-lab.workers.dev/) for the application, product catalogue, broker queue and repayment tools. The UI and HTTP clients use the same [versioned API](https://cedar-vale-lending-lab.mohpish-eurusd-lab.workers.dev/openapi.json). The [browser simulation](https://mohammad-pishdar.github.io/cedar-vale-lending-demo/) remains available for the original UI exercises. Its calculations stay in one browser tab.

Use a fresh browser context or HTTP cookie jar for each connected exercise. The first successful quote establishes a private session. A quote reference alone cannot retrieve the record. After 30 minutes the session loses access, including to later quotes in that session. Reloading clears the form. It does not extend the session.

### Request a practice quote

Send this JSON as `application/json` to `POST /api/v1/quotes` on the connected host.

```json
{
  "profile": "salaried",
  "purpose": "renovation",
  "amount": 12000,
  "months": 24,
  "disclosure": true
}
```

Expect HTTP 201, revision 1, a generated reference, 23 payments of $531.85 and a final payment of $531.82. Keep the same cookie jar for the next steps.

1. Read `GET /api/v1/quotes/{id}/schedule` and check that the final balance is zero.
2. Send `{"revision":1,"accept":true,"consent":true,"request_id":"practice-1"}` to `POST /api/v1/quotes/{id}/apply`. Expect 201 and `conditional`. An identical retry returns 200 and the same decision. Use a distinct key for each new application.
3. Read `GET /api/v1/quotes/{id}` for revision 2. The same URL from a different session returns 404.
4. Submit `{"revision":2,"confirm":true}` to `POST /api/v1/quotes/{id}/withdraw` and verify the outcome is `withdrawn`.

For changes before submission, post `revision` and a new `details` object to `/api/v1/quotes/{id}/revise`. An outdated revision returns 409. The synthetic `expired` profile issues a quote at day zero and simulates the 14-day expiry on the next operation. No shared clock is exposed.

| Profile         | Sample monthly income | Expected result with the original quote |
| --------------- | --------------------: | --------------------------------------- |
| `salaried`      |                $5,600 | Conditional pre-approval                |
| `self-employed` |                $5,600 | Review of income evidence               |
| `review`        |                $3,600 | Budget review                           |
| `limited`       |                $3,000 | Declined                                |
| `expired`       |                $5,600 | HTTP 410 when applying                  |

The connected form accepts $2,450 of living costs and $350 of existing repayments. Only the approved profile code, loan terms and declaration are sent for pricing. Names, contact details and individual budget values stay in the browser. The service rejects additional fields. Never put personal data in URLs, retry keys or input fields.

### Other exercises

- Filter `GET /api/v1/products` in **Loan products**, choose a purpose and return to the application.
- Select the correct **View file** button by its row in **Broker desk**. Its two fixed practice records are independent of session quotes.
- Use **Repayment tools** for an open shadow DOM calculator and a same-origin income verification frame.
- Submit form data to `POST /api/v1/preferences` or use the exact SOAP 1.2 training envelope in [the contract](openapi.json) at `POST /api/v1/verification`. Both endpoints are stateless. The envelope is matched literally.
- Check `GET /api/v1/health` before a hosted demonstration. An unavailable database or exhausted quota can interrupt a run. Never substitute a local pass for a failed hosted check.

### Run the connected lab privately

Use Node.js 24 with built-in SQLite. No package install, cloud credentials or external database is needed. Run these commands from the repository root.

```sh
node --test
node scripts/build.mjs
node scripts/preview.mjs
```

Open the printed loopback URL. Stop with Ctrl+C to discard the in-memory database. Local preview uses a loopback cookie in place of the production HTTPS-only cookie. It exercises the same request handler and migration. Platform rate limiting, scheduled database cleanup and edge delivery require the Worker environment. For deployments see [Operations](OPERATIONS.md).

## Legacy loopback service

For the original disposable clock and arbitrary synthetic budget exercises, download this repository and run `node local-api.cjs` from a terminal with a recent Node.js release (22 or later). No packages are required. The adapter binds only to `127.0.0.1` on an available port. Open the address it prints with `training/loans` appended for the browser journey backed by that local service. Stop with Ctrl+C. Each process holds up to 64 practice records and discards them on exit.

Send JSON to the printed local origin. Money in responses uses cents unless named `amount`, which uses whole dollars. Keys and reference values in examples are fictional.

```json
{
  "applicant": { "given": "Avery", "family": "Parker", "email": "avery.parker@example.test" },
  "amount": 12000,
  "months": 24,
  "purpose": "renovation",
  "employment": "employee",
  "income": 5600,
  "living": 2450,
  "commitments": 350,
  "disclosure": true
}
```

| Local method and path                 | Input and result                                                                                                                             |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /training/quotes`               | The details above create revision 1. The response includes an `id`.                                                                          |
| `GET /training/quotes/{id}`           | Read the current quote and any decision.                                                                                                     |
| `GET /training/quotes/{id}/schedule`  | Read the repayment rows and outstanding balances.                                                                                            |
| `POST /training/quotes/{id}/revise`   | Supply `revision` and a complete `details` object. The revision advances.                                                                    |
| `POST /training/quotes/{id}/apply`    | Supply `revision`, `accept: true`, `consent: true` and a unique `request_id`. A repeat of the accepted request returns the original outcome. |
| `POST /training/quotes/{id}/withdraw` | Supply the latest `revision` and `confirm: true` for a conditional or referred case.                                                         |
| `POST /training/clock`                | Advance this disposable session by a whole number of `days` between 1 and 30.                                                                |

The monthly training rate is 0.5%. Regular repayments and monthly interest round to cents, with a final balance adjustment. The separate $99 fee is included in the total. An illustrative negative remaining budget returns an unsuccessful outcome. Self-employed applicants and budgets with less than $500 remaining after repayment go to review. All other examples receive a conditional result. These rules exist solely to exercise software branches.

## Source and privacy

`index.html`, `style.css`, `app.js` and `model.js` form the browser app. The optional adapter serves the same UI with a loopback transport and runs the same model. Do not expose the adapter on a network. Do not submit real data, use these examples to make financial decisions or connect them to a real lender.

The two connected-site photographs are original AI-generated illustrations. The assets, icons and scripts are served locally by the site. No third-party analytics are embedded.

Released under the [MIT licence](LICENSE).
