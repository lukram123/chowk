# Chowk

Local shop deals for one pincode. A shop puts a Chowk QR on its counter; a customer scans it,
verifies their mobile number once, and gets a short-lived code to show the shopkeeper. The
shopkeeper types the code into the shop app and marks it used.

## What is in this repository

| Folder           | What it is                                                                     | Status        |
| ---------------- | ------------------------------------------------------------------------------ | ------------- |
| `web/`           | The site. TypeScript + Vite, no UI framework.                                  |               |
| `web/src/`       | Customer pages: a pincode's offers at `/p/<pincode>`, and the redemption page a shop's QR opens at `/s/<shop code>`. | First version |
| `web/src/shop/`  | Shop app at `/shop`: list the shop, run an offer, check codes, print the QR.   | First version |
| `functions/`     | Firebase Cloud Functions: code issuing and every shop operation.               | First version |
| `app/`           | Flutter customer app for Android and iOS.                                      | Not started   |

`firestore.rules`, `firestore.indexes.json` and `firebase.json` at the top level configure the
Firebase project.

## Try it with sample data

No Firebase project needed.

```sh
cd web
npm install
npm run dev
```

A dark banner marks demo mode. The verification code is always `123456`. Demo data lives in the
browser's local storage, so the customer page and the shop app share it.

- **Customer:** open `http://localhost:5173/p/560102` for the feed of offers, pick one (or go
  straight to `/s/MS2041`), redeem with any mobile number, and note the code. Other sample
  shops: `AB1007`, and `FB3300` (no offer).
- **Shop owner:** open `http://localhost:5173/shop` and sign in with `98765 43210` to run the
  sample shop MS2041. Check the customer's code there. Any other number lets you list a new shop.

To start the demo over, clear the site's local storage.

## Test end to end on your computer

This runs the real site against Firebase's local emulators: the real sign-in flow, the real
functions and the real database rules, with nothing in the cloud and no SMS sent. No Firebase
project is needed; the emulators use a stand-in project called `demo-chowk`.

You need Node.js 22, Java 11 or newer (for the Firestore emulator) and the Firebase CLI
(`npm install -g firebase-tools`).

1. Install once: `(cd functions && npm install)` and `(cd web && npm install)`.
2. Terminal 1: `cd functions && npm run emulators`. This builds the functions and starts the
   emulators. Their dashboard is at http://127.0.0.1:4000.
3. Terminal 2: `cd web && npm run dev:emulator`, then open http://localhost:5173.
4. Sign-in codes are not sent by SMS. Look for the code in the emulators' output in Terminal 1
   (the dashboard's logs show it too).
5. Use two browser windows, a normal one for the shop owner and a private one for the customer,
   because each window signs in as one person:
   - Owner: open `/shop`, sign in with any 10-digit mobile number, list a shop in pincode
     560102, publish an offer, and open **My QR**.
   - Customer: open `/`, which shows the 560102 feed. Pick the offer, tap **Redeem now**, sign in
     with a different number, and note the code.
   - Owner: **Check code**, type it, add a bill amount, **Mark as used**. Home now shows it.
   - Customer: reload the offer and redeem again. It should say the offer is already used.
   - Owner: tap **New offer** and publish a second one. Customer: open `/s/<shop code>` (what the
     QR opens); it now lists both offers to pick from.
6. The dashboard's Firestore tab shows the shops, deals and redemptions as they are written.

Everything is wiped when the emulators stop. `npm run seed:emulator` (in `functions/`, while the
emulators run) adds the sample shop MS2041 with an offer and no owner.

## Connect it to Firebase

1. Create a Firebase project. Pick `asia-south1` (Mumbai) for Firestore.
2. In Authentication, enable the Phone sign-in provider, add your site's domain to the
   authorised domains, and allow India in the SMS region policy (new projects allow no
   regions). For testing on real phones without SMS charges, add fictional phone numbers with
   fixed codes in the Phone provider's settings.
3. Create the Firestore database.
4. Move the project to the pay-as-you-go (Blaze) plan. Cloud Functions requires it. Check
   Firebase's current pricing for phone-verification SMS before launch.
5. In Storage, click Get started to create the default bucket (in `asia-south1` if offered).
   Shop photos are kept there.
6. Register a Web app in the project settings and copy its values into `web/.env.local`
   (see `web/.env.example`). Set `VITE_SITE_URL` to the address customers will open; it goes
   into every shop's QR code. Set `VITE_DEFAULT_PINCODE` to your launch pincode so the front
   page shows its offers.
7. Install the CLI and select the project:
   ```sh
   npm install -g firebase-tools
   firebase login
   firebase use --add
   ```
8. Build and deploy:
   ```sh
   (cd functions && npm install && npm test)
   (cd web && npm install && npm test && npm run build)
   firebase deploy --only firestore,storage,functions,hosting
   ```
9. Open `/shop` on your site, sign in with the shop owner's number, list the shop and publish an
   offer. Print the standee from **My QR**.

`cd functions && npm run seed` adds a sample shop and offer instead (needs
`gcloud auth application-default login`). No owner is attached to it, so it can be redeemed but
not managed from the shop app.

## How it works

### Pages

| Address              | What it shows                                                                  |
| -------------------- | ------------------------------------------------------------------------------ |
| `/`                  | The launch pincode's offers if `VITE_DEFAULT_PINCODE` is set, else the entry page. |
| `/p/<pincode>`       | Offers running in that pincode, newest first, with search and categories.      |
| `/s/<shop code>`     | One shop's offers and the redemption flow. This is what a shop's QR opens.     |
| `/pincode`, `/code`  | Entry page: type a pincode or a shop code.                                     |
| `/shop`              | The shop app.                                                                  |

### Customer

The feed is one Firestore query: live deals where `pincode` matches. Each deal carries a copy of
its shop's pincode, name and category for this.

1. The shop page reads `shops/<code>` and that shop's live deals straight from Firestore. With
   one offer it opens it; with several it lists them. A feed card opens one offer directly at
   `/s/<code>?offer=<deal id>`.
2. "Redeem now" signs the customer in with a one-time code sent to their mobile (first time only).
3. The page calls `redeemDeal` with the shop code and the deal id, which in one transaction:
   - checks the deal belongs to that shop, is live, has started and has not ended,
   - returns the customer's existing code if it is still valid,
   - refuses a second use of a one-use deal, and refuses once the deal's limit is reached,
   - otherwise issues a 4-digit code, unique among the shop's unexpired codes, valid for 10 minutes.
4. A code that expires unused can be renewed, up to 3 codes per customer per deal.

### Shop owner

The shop app never touches Firestore directly; each action is a function call.

| Function           | What it does                                                                        |
| ------------------ | ----------------------------------------------------------------------------------- |
| `registerShop`     | Lists the shop and gives it a code such as `MS2041`. One shop per mobile number.    |
| `getShopDashboard` | The shop, its offers with totals (open ones, then the 10 latest ended), and today.  |
| `createDeal`       | Publishes an offer. A shop can have up to 10 offers running or paused at once.      |
| `updateDeal`       | Edits, extends, pauses, resumes or ends one offer. An ended offer stays ended.      |
| `checkCode`        | Says whether a customer's code is valid at this shop, expired, or already used.     |
| `markCodeUsed`     | Marks the code used, with an optional bill amount, and updates the offer's totals.  |
| `setShopPhoto`     | Saves the shop photo (JPEG, PNG or WebP, up to 1.5 MB) to Storage, or removes it.   |
| `getMyProfile`     | The signed-in customer's name, mobile number and wish list (with each offer's state).|
| `saveProfile`      | Sets the customer's name (2 to 40 characters).                                     |
| `addToWishlist`    | Saves a running or upcoming offer to the wish list (up to 50).                     |
| `removeFromWishlist` | Takes an offer off the wish list.                                                |
| `setDealPhoto`     | Saves, replaces or removes one offer's photo. Ended offers cannot be changed.       |
| `setShopMapsUrl`   | Saves or clears the shop's Google Maps link. Only Google Maps addresses are kept.  |

The rules behind these are plain functions in `functions/src/redeem.ts` and
`functions/src/shop.ts`, tested without Firebase.

### Data model

All times are epoch milliseconds. "Today" on the dashboard is the day in India.

- `shops/{shopCode}`: `name`, `category`, `pincode`, `address`, `ownerUid`, `createdAt`
- `deals/{dealId}`: `shopCode`, `shopName`, `shopCategory`, `pincode` (copied from the shop),
  `headline`, `tag`, `terms[]`, `status` (`live` | `paused` | `ended`),
  `startsAt`, `endsAt`, `oneUsePerCustomer`, `maxRedemptions` (number or null), `unlockedCount`,
  `usedCount`, `firstVisitCount`, `billTotal`, `createdAt`, `updatedAt`
- `redemptions/{dealId}_{uid}`: `dealId`, `shopCode`, `uid`, `code`, `createdAt`, `expiresAt`,
  `status` (`unlocked` | `used`), `firstVisit`, `issueCount`, `usedAt`, `billAmount`
- `users/{uid}`: `phone`, `whatsappOptIn`, `updatedAt`

## Tests

```sh
(cd functions && npm test)   # redemption and shop rules
(cd functions && npm run test:rules)   # Firestore and Storage security rules, in the emulators
(cd web && npm test)         # formatting, feed filtering, offer state, QR encoder
```

GitHub Actions (`.github/workflows/ci.yml`) runs all of these on every pull request and every
push to `main`, as one check named `ci`: install, test and build in `web/` and `functions/`,
then the rules tests in the emulators. It uses `npm ci`, so commit `package-lock.json` in both
folders whenever dependencies change.

`npm run test:rules` starts the Firestore and Storage emulators (needs the Firebase CLI and
Java, as for `npm run emulators`), runs `functions/rules/*.test.ts` with
`@firebase/rules-unit-testing`, and stops them. It checks that anyone can read shops and live
deals, that no client can write anything, that a signed-in customer can read only their own
`users/<uid>` document and redemptions, that wish lists are readable by no client, and that
Storage refuses every client read, list and write. Run it after any change to
`firestore.rules` or `storage.rules`.

## Before a public launch

- Write the terms and privacy policy, and set `VITE_TERMS_URL` and `VITE_PRIVACY_URL`. The pages
  collect mobile numbers, so people need to see these before they verify.
- Turn on Firebase App Check for the web app and enforce it on the functions.
- Decide whether new shops should need approval. Today anyone with a verified mobile number can
  list a shop, and it is reachable at once by its code.
- Only the owner's mobile number can check codes. Staff logins are not built.
- The pages are built in the browser, so search engines and link previews see little of an
  offer's text. Pre-rendering the feed and offer pages would fix that.
