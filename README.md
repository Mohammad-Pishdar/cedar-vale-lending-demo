# Cedar Vale Lending Lab

Cedar Vale is a fictional lender for software testing practice. All amounts, dates, checks and decisions are invented. There is no financial service, loan offer, transaction, email delivery or credit check. Never use personal or financial information.

## Try the page

[Open the training site](https://mohammad-pishdar.github.io/cedar-vale-lending-demo/) and choose **Use sample details**. Review the fictional budget, tick the declaration and request an electronic quote. Explore the repayment schedule or download a printable HTML copy. Tick both confirmations to request a simulated decision. Reload to start again.

| Change to the sample | Expected result |
| --- | --- |
| Keep the sample profile | Conditional pre-approval with three outstanding checks |
| Choose self-employed | Manual review of income history |
| Set monthly income to 3,600 | Manual review of the remaining budget |
| Set monthly income to 3,000 | Repayment outside the fictional budget |
| Set the loan term to 36 months | Lower regular payments and a different total |
| Leave either confirmation unticked | No submission |
| Withdraw an open application | A closed outcome |

Use whole Australian dollars. The training range is $2,000 to $50,000 in $100 steps. Terms are 12, 24, 36, 48 or 60 months. The simulated clock starts on 1 May 2028 and quotes expire after 14 days.

The static page processes the form in browser memory. It has no analytics, external assets or storage. An optional download stays on your device. The hosting provider receives ordinary page requests and may log connection metadata. Use a current browser and an address ending in `@example.test`.

## Optional local HTTP service

The public website is static. No public HTTP application service is exposed. For API testing, download this repository and run `node local-api.cjs` from a terminal with a recent Node.js release (22 or later). No packages are required. The adapter binds only to `127.0.0.1` on an available port. Open the address it prints with `training/loans` appended for the browser journey backed by that local service. Stop with Ctrl+C. Each process holds up to 64 practice records and discards them on exit.

Send JSON to the printed local origin. Money in responses uses cents unless named `amount`, which uses whole dollars. Keys and reference values in examples are fictional.

```json
{
  "applicant": {"given": "Avery", "family": "Parker", "email": "avery.parker@example.test"},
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

| Local method and path | Input and result |
| --- | --- |
| `POST /training/quotes` | The details above create revision 1. The response includes an `id`. |
| `GET /training/quotes/{id}` | Read the current quote and any decision. |
| `GET /training/quotes/{id}/schedule` | Read the repayment rows and outstanding balances. |
| `POST /training/quotes/{id}/revise` | Supply `revision` and a complete `details` object. The revision advances. |
| `POST /training/quotes/{id}/apply` | Supply `revision`, `accept: true`, `consent: true` and a unique `request_id`. A repeat of the accepted request returns the original outcome. |
| `POST /training/quotes/{id}/withdraw` | Supply the latest `revision` and `confirm: true` for a conditional or referred case. |
| `POST /training/clock` | Advance this disposable session by a whole number of `days` between 1 and 30. |

The monthly training rate is 0.5%. Regular repayments and monthly interest round to cents, with a final balance adjustment. The separate $99 fee is included in the total. An illustrative negative remaining budget returns an unsuccessful outcome. Self-employed applicants and budgets with less than $500 remaining after repayment go to review. All other examples receive a conditional result. These rules exist solely to exercise software branches.

## Source and privacy

`index.html`, `style.css`, `app.js` and `model.js` form the browser app. The optional adapter serves the same UI with a loopback transport and runs the same model. Do not expose the adapter on a network. Do not submit real data, use these examples to make financial decisions or connect them to a real lender.

Released under the [MIT licence](LICENSE).
