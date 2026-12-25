import { DEVELOPER as D, LEGAL_UPDATED, type LegalDoc } from '../developer';

/** Legal documents (EN). Keep aligned with it.ts (the reference version). */
const contact = `${D.name}, ${D.street}, ${D.city}, ${D.country.en} · ${D.email}`;

export const en: Record<LegalDoc, string> = {
  terms: `# Terms and conditions

Last updated: ${LEGAL_UPDATED}

## 1. Who we are
The AlbA app is developed and distributed by ${contact} ("we"). By using the app you accept these terms.

## 2. What the app is
AlbA is a personal wellness coach: it reads the data you choose to share (Apple Health or Health Connect, profile, journal, documents), keeps it encrypted on your phone and gives you lifestyle, sleep, activity and nutrition advice with the help of artificial intelligence.

**AlbA is not a medical device and does not provide diagnoses, treatments or medical advice.** Please also read the **Legal disclaimer**.

## 3. Requirements
- You must be at least 16 years old.
- You are responsible for the accuracy of the data you enter and for using the app properly.

**Price and free trial.** The app can be used free of charge for 15 days. After that, the coach (chat, voice, notifications and analyses) is unlocked with a one-time in-app purchase (CHF 5 or the equivalent shown by the store), with no subscription. The purchase is processed by Apple or Google under their terms and can be restored on other devices with the same store account. Your data stays viewable and shareable even without the purchase.

## 4. Artificial intelligence and third-party services
- By default the app uses your phone's AI (Apple Intelligence or Gemini Nano), which runs on the device. On iPhones with iOS 27, Apple Intelligence can use **Private Cloud Compute**, Apple's private servers, for better answers; you can turn this off in the AI settings.
- If you choose an online AI service (OpenAI, Anthropic, Google), the app contacts it directly from your phone with **your** access key. Your relationship with that service is governed by its terms; any costs are charged by that provider to your account. We are not responsible for the availability, costs or answers of third-party services.
- Keep your access key safe: it is stored encrypted on your phone and we never receive it.
- AI answers can be incomplete or wrong: always assess them critically.

## 5. Permitted use
You may use the app for personal purposes. You may not use it to provide healthcare services to others, circumvent its protections, decompile it beyond what the law allows, or use it unlawfully.

## 6. Intellectual property
The app, its code, design and content belong to ${D.name} or their respective owners. Third-party trademarks (e.g. Apple Health, OpenAI, Anthropic, Google, Withings) belong to their owners and are mentioned only to indicate compatibility.

## 7. Availability and changes
We may update, change or discontinue the app or individual features. Features marked "coming soon" are not guaranteed.

## 8. Liability
To the extent permitted by Swiss law, we exclude all liability for damages arising from the use of the app, AI answers or third-party services, except in cases of intent or gross negligence. Mandatory consumer rights remain unaffected.

## 9. Changes to these terms
We may change these terms; the current version is always available in the app. By continuing to use the app after a change, you accept the new terms.

## 10. Governing law and jurisdiction
Swiss law applies. Place of jurisdiction: Locarno, subject to mandatory consumer jurisdictions.

## Contact
${contact}
`,

  privacy: `# Privacy policy

Last updated: ${LEGAL_UPDATED}

## The principle
**Your health data stays on your phone.** AlbA has no server for health data: we do not receive it, see it or sell it. No advertising, no profiling, no analytics or tracking tools.

## Controller
${contact}. The Swiss Federal Act on Data Protection (FADP) applies and, for users in the EU/EEA, the GDPR.

## What data the app processes (on your phone)
- **Health data** you authorise from Apple Health or Health Connect (e.g. steps, sleep, heart rate, weight, workouts, symptoms, nutrients, daylight and noise).
- **Writing to Apple Health**, only if you turn on “Also save to Apple Health”: the app writes your food diary (calories, nutrients, water), the weight and height you enter by hand and your journal mood. Apple Health stays on your phone and syncs with iCloud only according to your Apple settings.
- **Food diary**: the foods you or the coach log, with estimated calories and nutrients. On iPhone, if you turn it on, the app also saves them to Apple Health, which stays on your phone.
- **Profile**: name, age, height, goals, conditions, medications and allergies you enter.
- **Journal**: mood, energy, symptoms and notes (written by you or noted by the coach at your request).
- **Documents**: reports, lab results and photos you add or share with the app, with the values and summary the AI reads from them.
- **Conversations** with the coach, and the coach's memory: short summaries of past conversations and lasting facts you told it (you can see and delete them in Settings).

They are stored in an **encrypted** database (SQLCipher, AES-256) on the device; the key is kept in the system's protected keychain and never leaves the phone. Automatic cloud backup of this data is disabled.

## When data leaves your phone
Only in the following cases, and always directly from your phone to the service you chose (never through us):

1. **Online AI** (OpenAI, Anthropic, Google), only if you turn it on: with each question the app sends your message, a summary of the relevant data (e.g. sleep and step averages) and any attachments. If the coach is proactive, the same summary is also sent once a day to prepare your morning check-in. Each document you add to your health records is also sent once, so the AI can read its values and summarise it; each finished conversation is also sent once to write its summary and note lasting facts for the coach's memory; with the phone's AI the text of PDFs and photos is read on the device. The provider processes them under its own privacy policy; its servers may be located outside Switzerland and the EU (e.g. in the USA). With OpenAI we ask for conversations not to be stored (\`store: false\`). With the **phone's AI** (the default) nothing leaves the device, except with Private Cloud Compute (point 2). In the food diary, the sentence you use to describe a meal or the **photo of your plate** is sent to estimate calories and nutrients: the photo is not saved, on your phone or anywhere else.
2. **Apple Private Cloud Compute** (iPhone with iOS 27, phone's AI): when it is on, Apple Intelligence can process the request (your message and the summary of relevant data) on Apple's private servers instead of on the phone. Apple uses this data only to answer, does not keep it and cannot see it; the servers may be outside Switzerland and the EU. You can turn it off in AI provider › Phone AI: everything then stays on the device.
3. **Voice**: transcription happens on the phone when possible; otherwise Apple's or Google's speech service is used. In the **voice conversation with OpenAI**, audio is streamed to OpenAI in real time.
4. **Sharing and exporting** that you start (e.g. opening a document in another app, or sending your health summary to another app such as ChatGPT with "Share summary"). The app you choose then processes the data under its own privacy policy.

5. **Purchase**: the payment is handled entirely by Apple (App Store) or Google (Google Play); we receive no payment data. The app only asks the store whether the purchase exists.
6. **Withings**, only if you connect it: you sign in on Withings' official page (AlbA never sees your password) and your phone downloads your data (e.g. weight, body composition, blood pressure, sleep) directly from Withings. Withings requires an app secret to grant and renew access, so only the **access token** (never your health data) passes every few hours through a technical service of ours hosted by Expo (EAS Hosting), which does not store it. You can disconnect Withings at any time in Integrations.

## Permissions
Health, microphone, speech recognition, camera and photos are requested only when needed, and you can revoke them at any time in your phone's settings.

## Retention and deletion
Data stays as long as you keep it. You can delete individual items in the app; uninstalling the app deletes the encrypted database. Data held by AI providers is subject to their retention policies.

## Your rights
You have the right of access, rectification, erasure, restriction, portability and objection. Since the data is on your device, you can exercise most of these rights directly in the app. Questions: ${D.email}. You can also contact the Swiss Federal Data Protection and Information Commissioner (FDPIC) or the authority in your country.

## Children
The app is not intended for people under 16.

## Changes
We will update this policy if the way data is processed changes; the date at the top shows the latest revision.
`,

  disclaimer: `# Legal disclaimer

Last updated: ${LEGAL_UPDATED}

## Not medical advice
AlbA is a wellness and information app. **It is not a medical device** and does not replace doctors, pharmacists or other healthcare professionals. It does not diagnose, prescribe treatments, and must not be used to make treatment decisions.

## Medications and treatments
Do not start, stop or change medications, supplements or treatments based on the app's suggestions: always talk to your doctor.

## Emergencies
In an emergency call **144** (Switzerland) or **112** (Europe) immediately, or your doctor. Do not use the app for emergencies.

## Artificial intelligence
Suggestions are generated by AI models that can be wrong, incomplete or out of date. Assess them critically.

## Approaches and diets
Non-conventional approaches (e.g. Traditional Chinese Medicine, Ayurveda, naturopathy) and diets (e.g. ketogenic, Healthy Keto, lectin-free, carnivore) are offered as your personal choice and as a complement. Some claims by their authors are not supported by scientific evidence. If you have medical conditions, take medications, or are pregnant or breastfeeding, ask your doctor before changing your diet or starting a fast.

## Data
Measurements depend on the source devices and apps and may contain errors or gaps.

## Trademarks
Apple Health, Apple Intelligence, Health Connect, OpenAI, Anthropic, Google, Gemini, Withings and the other trademarks mentioned belong to their respective owners. AlbA is not affiliated with or endorsed by them.
`,

  impressum: `# Imprint

**${D.name}**
${D.street}
${D.city}
${D.country.en}

Owner: ${D.owner}

Email: ${D.email}
Phone: ${D.phone}
Website: ${D.website}

Business ID (UID): ${D.uid}
Commercial register: ${D.commercialRegister}

## Responsible for content
${D.owner}, address as above.

## Disclaimer
Although the app has been built with care, we do not guarantee that its content is accurate, complete or up to date. Links to third-party websites and services are beyond our control.
`,
};
