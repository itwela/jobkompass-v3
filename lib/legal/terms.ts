import { LEGAL_EFFECTIVE_LABEL, OPERATOR, type LegalDoc } from "./types";

/**
 * Terms of service. Prices and limits are stated in words here on purpose: this is the agreement,
 * so it must not change silently when a constant changes. Update this file with any price or plan change.
 */
export const TERMS: LegalDoc = {
  slug: "terms",
  kicker: "Terms",
  title: "Terms of service",
  description: "The agreement between you and JobKompass when you use the site, the app, the Chrome extension or the jk tool.",
  summary: [
    "You must be 18 or older. Your resumes and other content stay yours.",
    "Premium renews automatically until you cancel. Cancel any time in Settings under Manage billing; you keep access until the paid period ends.",
    "AI writes drafts, and it can be wrong. You are responsible for what you send to an employer. We do not promise interviews or job offers.",
    "Disputes go to individual arbitration, not class actions. You can opt out within 30 days of creating your account.",
  ],
  sections: [
    {
      id: "agreement",
      title: "The agreement",
      blocks: [
        { p: `These terms are a contract between you and ${OPERATOR.name}, an individual based in ${OPERATOR.place}, who operates JobKompass ("JobKompass", "we", "us"). They cover myjobkompass.com, the JobKompass app, the Chrome extension and the jk command-line tool (together, the "service").` },
        { p: "By creating an account or using the service you agree to these terms and to the [privacy policy](/privacy). If you do not agree, do not use the service." },
      ],
    },
    {
      id: "who-can-use",
      title: "Who can use JobKompass",
      blocks: [
        { p: "You must be at least 18 years old and able to enter a contract. The service is built for job seekers in the United States. You may not use it if you have been suspended from it before." },
      ],
    },
    {
      id: "account",
      title: "Your account",
      blocks: [
        {
          list: [
            "Give accurate details and keep them current.",
            "Keep your password and any keys you create private. You are responsible for what happens through your account and your keys.",
            "Tell us right away at the email below if you think someone else has access.",
            "One person per account. Do not share or sell an account.",
          ],
        },
      ],
    },
    {
      id: "the-service",
      title: "What the service does, and its limits",
      blocks: [
        { p: "JobKompass helps you track job applications, tailor resumes and cover letters to job postings, and prepare for interviews. Much of this is done by AI models." },
        {
          list: [
            "AI output is a draft. It can contain mistakes, leave things out or describe your experience inaccurately. Read and correct every document before you use it.",
            "You are responsible for the truth of what you send to an employer. Do not submit claims about yourself that are not true.",
            "We do not guarantee that a document will pass any applicant tracking system, or that you will get an interview or a job.",
            "JobKompass does not give legal, financial or professional career advice, and it is not an employment agency or recruiter.",
            "Features may change, and we may add or remove features. If we remove a feature you pay for, see \"Refunds\".",
          ],
        },
      ],
    },
    {
      id: "your-content",
      title: "Your content",
      blocks: [
        { p: "You keep ownership of the resumes, cover letters, postings, notes, messages and files you put into JobKompass, and of the documents it produces for you." },
        { p: "You give us permission to store, copy, process and display that content only as needed to run the service for you, including sending it to the AI model providers and other companies named in the privacy policy. This permission ends when you delete the content or your account, apart from backups and records we must keep by law." },
        { p: "You confirm that you have the right to use what you upload, and that it does not break the law or anyone else's rights. If you enter other people's details, such as an interviewer's name or email, you are responsible for having a proper reason to do so." },
      ],
    },
    {
      id: "plans",
      title: "Plans and limits",
      blocks: [
        {
          table: {
            head: ["Plan", "Price", "What is included"],
            rows: [
              ["Free", "$0", "2 AI documents a month and up to 10 tracked jobs"],
              ["Premium, monthly", "$19.99 a month, renewing monthly", "180 AI documents a month, unlimited tracked jobs, all templates, the Chrome extension, and jk tool and agent access"],
              ["Premium, quarterly", "$39 every 3 months, renewing every 3 months", "The same as Premium monthly"],
              ["Lifetime", "$99 once, never renews", "60 AI documents a month, unlimited tracked jobs, all templates and the Chrome extension"],
            ],
          },
        },
        { p: "Monthly document allowances reset each month and do not carry over. The prices and features shown on the [pricing page](/pricing) when you buy are the ones that apply to your purchase. Sales tax may be added where required." },
      ],
    },
    {
      id: "billing",
      title: "Billing, free trial, renewal and cancellation",
      blocks: [
        { h3: "Automatic renewal" },
        { p: "Premium is a subscription. **It renews automatically at the end of each billing period (every month, or every 3 months on the quarterly plan) and your payment method is charged the price of your plan each time, until you cancel.**" },
        { h3: "Free trial" },
        { p: "If you have not subscribed before, Premium monthly starts with a 3-day free trial. You enter a payment method when you start it. **Unless you cancel before the trial ends, you are charged $19.99 when it ends and then every month until you cancel.** The quarterly plan and Lifetime have no trial." },
        { h3: "How to cancel" },
        { p: "You can cancel online at any time: open the app, go to Settings, then Plan and usage, and choose Manage billing. That opens the billing page where you can cancel in a few clicks. You can also email us and we will cancel it for you. Cancelling stops future charges. You keep Premium until the end of the period you have already paid for, then your account moves to the Free plan and your data stays." },
        { h3: "Price changes" },
        { p: "If we raise the price of your subscription, we will email you at least 30 days before the new price applies to you, with a reminder of how to cancel. The new price starts at your next renewal after that notice." },
        { h3: "Failed payments" },
        { p: "If a renewal payment fails, we or our payment processor may retry it. If it still fails, your Premium access ends and your account moves to the Free plan." },
        { p: "Payments are processed by Stripe. We never receive or store your full card number." },
      ],
    },
    {
      id: "refunds",
      title: "Refunds",
      blocks: [
        { p: "Payments are not refundable, except where the law requires a refund or where we say otherwise here. We do not give partial refunds for unused time when you cancel." },
        { p: "If you were charged by mistake, or we removed a paid feature that mattered to you, email us within 30 days of the charge and we will look at it fairly. If a payment is refunded or reversed by your bank, the plan it paid for ends." },
      ],
    },
    {
      id: "lifetime",
      title: "The Lifetime plan",
      blocks: [
        { p: "Lifetime is a one-time payment that does not renew. It gives your account the Lifetime features for as long as JobKompass operates the service. It is not a promise to run the service forever, it applies to one account, and it cannot be transferred or resold. If we ever plan to shut the service down, we will give Lifetime holders at least 60 days' notice and a way to export their documents." },
        { p: "If you buy Lifetime while you have a Premium subscription, the subscription stops renewing and ends at the close of its current period." },
      ],
    },
    {
      id: "acceptable-use",
      title: "Acceptable use",
      blocks: [
        { p: "You agree not to:" },
        {
          list: [
            "break the law or anyone else's rights, including their privacy and intellectual property;",
            "create documents that impersonate another person or contain credentials you do not hold, for the purpose of deceiving an employer;",
            "upload malware, or try to get into accounts, data or systems you are not allowed to access;",
            "scrape the service, overload it, get around plan limits or rate limits, or resell access to it;",
            "use the AI features to produce unlawful, harassing or hateful content, or to build a competing model;",
            "use the Chrome extension or jk tool in a way that breaks the terms of the websites you use them on.",
          ],
        },
      ],
    },
    {
      id: "tools",
      title: "The Chrome extension, the jk tool and keys",
      blocks: [
        { p: "Keys you create for the extension or the jk tool act with your authority. Any program that holds a key can read and change the jobs and documents in your account. Only give a key to tools you trust, and delete it in Settings if you no longer need it. You are responsible for actions taken with your keys, including by AI agents you connect." },
      ],
    },
    {
      id: "shared-links",
      title: "Shared resume links",
      blocks: [
        { p: "When you turn on a share link, anyone with the link can view and download that resume. You decide who gets the link and you are responsible for sharing it. Turn sharing off to stop access through the link." },
      ],
    },
    {
      id: "third-parties",
      title: "Other companies' services",
      blocks: [
        { p: "JobKompass relies on other companies for hosting, payments, sign-in and AI models, and it links to job boards and employers' sites. We are not responsible for their services or content, and your use of them is subject to their own terms. Names and logos of other companies shown in JobKompass belong to their owners and do not mean they endorse us." },
      ],
    },
    {
      id: "our-property",
      title: "What belongs to us",
      blocks: [
        { p: "The JobKompass software, design, templates, name and logo belong to us and are protected by law. We give you a personal, non-transferable right to use the service under these terms. You may freely use the resumes and cover letters you produce with our templates. If you send us ideas or feedback, we may use them without owing you anything." },
      ],
    },
    {
      id: "copyright",
      title: "Copyright complaints",
      blocks: [
        { p: `If you believe content on JobKompass infringes your copyright, email [${OPERATOR.email}](mailto:${OPERATOR.email}) with: a description of your work, where the material appears, your contact details, a statement that you believe in good faith the use is not authorized, a statement under penalty of perjury that your notice is accurate and that you are the owner or authorized to act for them, and your signature. We remove infringing material and close the accounts of repeat infringers.` },
      ],
    },
    {
      id: "ending",
      title: "Ending or suspending accounts",
      blocks: [
        { p: "You can stop using JobKompass at any time and delete your account in Settings, or ask us to delete it. Deleting your account is permanent: it cancels a paid subscription without a refund for unused time, and Lifetime access ends with the account and cannot be restored. We may suspend or close an account that breaks these terms, puts the service or other people at risk, or is used for fraud. Where we reasonably can, we will warn you first and give you a chance to export your documents. If we close a paid account without a breach on your side, we will refund the unused part of the current period." },
      ],
    },
    {
      id: "disclaimers",
      title: "Disclaimers",
      blocks: [
        { p: "THE SERVICE IS PROVIDED \"AS IS\" AND \"AS AVAILABLE\". TO THE FULLEST EXTENT THE LAW ALLOWS, WE DISCLAIM ALL WARRANTIES, EXPRESS OR IMPLIED, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICE WILL BE UNINTERRUPTED OR ERROR-FREE, THAT AI OUTPUT WILL BE ACCURATE, OR THAT USING THE SERVICE WILL LEAD TO INTERVIEWS OR EMPLOYMENT." },
        { p: "Some states do not allow certain disclaimers, so parts of this section may not apply to you." },
      ],
    },
    {
      id: "liability",
      title: "Limit of liability",
      blocks: [
        { p: "TO THE FULLEST EXTENT THE LAW ALLOWS, WE ARE NOT LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE DAMAGES, OR FOR LOST PROFITS, LOST INCOME, LOST JOB OPPORTUNITIES OR LOST DATA, ARISING FROM YOUR USE OF THE SERVICE. OUR TOTAL LIABILITY FOR ANY CLAIM IS LIMITED TO THE GREATER OF THE AMOUNT YOU PAID US IN THE 12 MONTHS BEFORE THE CLAIM AROSE OR $100." },
        { p: "Nothing in these terms limits liability that cannot be limited by law. Some states do not allow these limits, so parts of this section may not apply to you." },
      ],
    },
    {
      id: "indemnity",
      title: "If your use causes a claim against us",
      blocks: [
        { p: "If someone brings a claim against us because of content you uploaded, your breach of these terms or your misuse of the service, you agree to cover our reasonable costs and losses from that claim, to the extent the law allows." },
      ],
    },
    {
      id: "disputes",
      title: "Disputes: arbitration and no class actions",
      blocks: [
        { note: "Please read this section carefully. It affects how disputes are resolved." },
        { h3: "Talk to us first" },
        { p: `Before starting any claim, you and we agree to try to settle it informally. Email [${OPERATOR.email}](mailto:${OPERATOR.email}) with your name, your account email, what happened and what you want. If we have a claim against you, we will email the address on your account. If it is not settled within 30 days, either side may start arbitration.` },
        { h3: "Binding individual arbitration" },
        { p: "Any dispute between you and us that arises from these terms or the service will be decided by binding arbitration run by the American Arbitration Association under its Consumer Arbitration Rules, by one arbitrator, and not in court. The arbitration may take place by phone, video or written submissions, or in person in the county where you live or in Georgia. The Federal Arbitration Act governs this section. The arbitrator's decision is final and can be entered in any court with authority." },
        { h3: "No class actions" },
        { p: "**YOU AND WE EACH AGREE TO BRING CLAIMS ONLY AS INDIVIDUALS, NOT AS A PLAINTIFF OR CLASS MEMBER IN ANY CLASS, COLLECTIVE OR REPRESENTATIVE PROCEEDING, AND YOU AND WE EACH GIVE UP THE RIGHT TO A JURY TRIAL.** The arbitrator may not combine more than one person's claims. If this paragraph is found unenforceable for a claim, that claim goes to court instead and the rest of this section still applies." },
        { h3: "What is not covered" },
        { p: "Either side may bring an individual claim in small claims court, and either side may go to court to stop misuse of intellectual property or unauthorized access to the service." },
        { h3: "Fees" },
        { p: "Fees are set by the AAA rules. For claims under $10,000 that are not frivolous, we will pay the AAA filing, administration and arbitrator fees beyond what you would pay to file in court." },
        { h3: "Your right to opt out" },
        { p: `You can opt out of arbitration and the class action waiver. Email [${OPERATOR.email}](mailto:${OPERATOR.email}) within 30 days of first creating your account (or within 30 days of ${LEGAL_EFFECTIVE_LABEL} if your account is older) with your name, your account email and the sentence "I opt out of arbitration". Opting out does not affect any other part of these terms.` },
      ],
    },
    {
      id: "law",
      title: "Governing law and courts",
      blocks: [
        { p: "These terms are governed by the laws of the State of Georgia, without regard to its conflict of law rules, except that consumer protection laws of the state where you live still apply to you where they must. For any dispute that is not subject to arbitration, you and we agree to the state and federal courts located in Georgia." },
      ],
    },
    {
      id: "changes",
      title: "Changes to these terms",
      blocks: [
        { p: "We may update these terms. If a change is material, we will tell you by email or in the app at least 14 days before it takes effect. If you keep using the service after that date, you accept the new terms; if you do not agree, you can cancel and stop using the service before then. Changes to the arbitration section do not apply to disputes we already knew about." },
      ],
    },
    {
      id: "general",
      title: "General",
      blocks: [
        { p: "These terms and the privacy policy are the whole agreement between you and us about the service. If part of these terms is found unenforceable, the rest still applies. If we do not enforce a term, that is not a waiver of it. You may not transfer this agreement; we may transfer it to a company that takes over the service, which must honor these terms. Sections that by their nature should outlast your account, such as those on content, liability and disputes, continue after it ends." },
      ],
    },
    {
      id: "contact",
      title: "Contact",
      blocks: [{ p: `${OPERATOR.name}, operator of JobKompass, ${OPERATOR.place}. Email: [${OPERATOR.email}](mailto:${OPERATOR.email}). You can also use the [contact page](/contact).` }],
    },
  ],
};
