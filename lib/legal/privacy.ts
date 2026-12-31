import { OPERATOR, type LegalDoc } from "./types";

/**
 * Privacy policy. Every statement here describes what the code does today.
 * If a vendor, cookie or data flow changes, change this file in the same commit.
 */
export const PRIVACY: LegalDoc = {
  slug: "privacy",
  effective: { day: "2026-12-30", label: "December 30, 2026" },
  kicker: "Privacy",
  title: "Privacy policy",
  description: "What JobKompass collects, why, who receives it, and the choices you have.",
  summary: [
    "We collect what you give us: your account details, resumes, cover letters, job postings, notes and chat messages.",
    "To write documents for you, that content is sent to AI model providers. We do not sell your data and we show no ads.",
    "Cookie-based analytics is off until you accept. Before you answer, we count visits and key actions without cookies, and all analytics stops if you decline or your browser sends a privacy signal.",
    `You can download a copy of your data or delete your account yourself at any time in Settings, or email ${OPERATOR.email}.`,
  ],
  sections: [
    {
      id: "who-we-are",
      title: "Who we are",
      blocks: [
        { p: `JobKompass (myjobkompass.com, the JobKompass Chrome extension and the jk command-line tool) is operated by ${OPERATOR.name}, an individual based in ${OPERATOR.place}. In this policy "JobKompass", "we" and "us" mean the operator.` },
        { p: `For anything about your data, email [${OPERATOR.email}](mailto:${OPERATOR.email}). We answer privacy requests within 45 days.` },
      ],
    },
    {
      id: "what-we-collect",
      title: "What we collect",
      blocks: [
        {
          table: {
            head: ["What", "Examples", "Where it comes from"],
            rows: [
              ["Account details", "Name, username, email address, a hashed password, or your Google name, email and profile picture if you sign in with Google", "You, or Google when you choose Google sign-in"],
              ["Documents", "Resumes and cover letters you upload or create, including the contact details, work history and education in them, and the PDF files", "You"],
              ["Job search records", "Companies, job titles, links, posting text, status, pay, dates and your notes", "You, the Chrome extension when you click Save, or the jk tool when you run a command"],
              ["Interview notes", "Notes, stories and flashcards, and any interviewer names or emails you type in", "You"],
              ["Chat", "Messages you send the assistant, files or images you attach, and its replies", "You"],
              ["Answers to resume questions", "What you type when JobKompass asks about a bullet point", "You"],
              ["Billing records", "Your plan, renewal dates and Stripe customer and subscription ids. We never receive your card number.", "Stripe"],
              ["Messages to us", "Name, email, subject and message from the contact form or email", "You"],
              ["Free resume generator", "Name, email, and a record of each use (time, template, size). The resume you submit is used to build the PDF and is not stored on our servers.", "You"],
              ["Keys", "Chrome extension keys and jk tool keys you create, and a log of what each tool key did", "You and your tools"],
              ["AI use records", "For each AI request: the time, the feature, your plan, whether it came from the website, the Chrome extension or the jk tool (and which of your keys), the model, its length, how long it took, whether it worked and what it cost us. Never the content.", "Our servers, when you use an AI feature"],
              ["Account activity", "When you made your account and how you signed up, the setup steps you reached or skipped, and each time you add a resume, save a job, have a resume written, download one or open checkout: the time, whether it worked and why not. Never the content or a file name. If you accept analytics, also which screens you open and a few buttons you press in the app.", "Our servers and your browser, while you are signed in"],
              ["Emails we send you", "Each email we send you: the time, the subject and words, why it was sent, and whether it arrived. Security codes are blanked out.", "Our servers and Resend"],
              ["Technical data", "IP address in server logs, browser type, pages requested, error reports", "Your browser"],
              ["Cookie-free visit counts, before you answer", "Pages visited, the site that referred you, campaign tags in the link, clicks on a few buttons (sign up, the free resume generator, upgrade and checkout), sign-up and purchase counts, IP address and browser type (no cookies or account link)", "Your browser"],
              ["Full analytics, only if you accept", "Pages visited, where you click, masked recordings of visits to public pages, error reports, the site that referred you, campaign tags in the link, IP address and browser type, linked to your account once signed in", "Your browser"],
            ],
          },
        },
        { p: "We do not ask for Social Security numbers, bank details, health information or government ID. Please leave them out of your documents." },
      ],
    },
    {
      id: "how-we-use-it",
      title: "How we use it",
      blocks: [
        {
          list: [
            "To run your account and keep you signed in.",
            "To write, tailor and export resumes and cover letters, read job postings, prepare interview material and answer your chat messages.",
            "To take payment and apply the limits of your plan.",
            "To reply when you contact us and to send account messages such as a welcome and password reset codes.",
            "To see what our AI features cost to run, who uses them and whether plans cover that cost.",
            "To see where people get stuck or something breaks in their account, and fix it. We get an email when someone joins and when one of these steps fails.",
            "To find and fix errors, prevent abuse and enforce rate limits.",
            "Unless you decline or your browser sends a privacy signal, to count visits and key actions; if you accept analytics, to see which pages and features people use so we can improve them.",
            "To send you a short reminder if you made an account and stopped partway, or have been away for a while. We send one, then nothing more until you come back. Each one has a link that turns them off, and you can turn them off in Settings.",
            "If you ask for them, to send occasional job search tips by email. Every such email has an unsubscribe link.",
          ],
        },
        { p: "We do not sell your personal information, we do not share it for advertising, and we do not use it to build advertising profiles." },
      ],
    },
    {
      id: "ai",
      title: "How AI is used",
      blocks: [
        { p: "JobKompass uses AI models to do its main work. When you ask it to tailor a resume, write a cover letter, read a posting, prepare for an interview or answer a chat message, the content needed for that task is sent to a model. That can include your full resume with your contact details, the job posting, your notes and answers, and files you attach." },
        { p: "Requests go through OpenRouter, which passes them to the company that runs the model. Today those models come from OpenAI, Anthropic and Google. These companies process the request to produce the answer and may keep it for a limited time under their own terms, for example to detect abuse." },
        { p: "We do not train AI models on your content. AI output can be wrong: read every document before you send it." },
      ],
    },
    {
      id: "who-receives-it",
      title: "Who receives your data",
      blocks: [
        { p: "We use these companies to run the service. Each gets only what its job needs." },
        {
          table: {
            head: ["Company", "What it does for us", "What it receives"],
            rows: [
              ["Convex", "Database, file storage and sign-in", "Everything stored in your account"],
              ["Vercel", "Website hosting and cookie-free visit counts", "Pages requested, IP address, browser type"],
              ["OpenRouter, and through it OpenAI, Anthropic and Google", "AI models", "The content of each AI request, as described above"],
              ["Stripe", "Payments and the billing page", "Your email, plan and payment details. Stripe collects card details directly."],
              ["Resend", "Sends account emails: a welcome message, reminders if you have not turned them off, password reset codes, email change and verification codes, and the notice that your email was changed or your account deleted. Also alerts to us.", "Your email address and the content of that email. Alerts to us carry your name and what failed."],
              ["Railway", "Hosts our own PDF builder", "The text of the document being turned into a PDF"],
              ["PostHog", "Cookie-free visit counts before you answer; full analytics and error reports if you accept (nothing is sent if you decline or your browser sends a privacy signal)", "Before you answer: pages, the site that referred you, campaign tags, key button clicks, sign-up and purchase counts, IP address and browser type. If you accept: also click heatmaps, masked recordings of public pages, error details with emails removed, and your account once signed in."],
              ["Google", "Sign in with Google, and company logos in your job list", "Sign-in details you approve; for logos, the company's web address and your IP address"],
            ],
          },
        },
        { p: "We may also disclose information when the law requires it, to protect someone's safety or our legal rights, or to a successor if the service is transferred, who must keep to this policy." },
      ],
    },
    {
      id: "analytics-choice",
      title: "Analytics and your choice",
      blocks: [
        { p: "Analytics that uses a cookie is off by default. It starts only after you accept it on the card shown on your first visit, and you can change your answer at any time on the [privacy choices](/privacy-choices) page." },
        { p: "Before you answer that card, PostHog counts visits in cookieless mode. It records the page visited, the site that referred you, campaign tags in the link, clicks on a few buttons (sign up, the free resume generator, upgrade and checkout), plus sign-ups and purchases as counts. It sets no cookie, stores nothing in your browser, and gives you no id. PostHog receives your IP address and browser type with each event, and makes a one-way hash on its own servers from your IP address and browser details with a key that changes every day, so a visit can't be followed across days. Before you answer, there are no heatmaps, no recordings, no error reports, and visits are never linked to your account. If you decline, or your browser sends Global Privacy Control or Do Not Track, nothing is sent to PostHog at all." },
        { p: "If you accept, PostHog records the pages you visit and where you click. On public pages only (the home page, pricing, contact and the legal pages) it also makes a recording of the visit in which all text and everything you type is hidden. Recordings are never made inside the app or on sign-in pages. Names, emails and document content are removed before anything is sent." },
        { p: "If your browser sends a Global Privacy Control or Do Not Track signal, we treat that as a no: analytics stays off and no card is shown." },
        { p: "This choice does not cover the account activity record described under What we collect. That record is part of your account, stays in our own database, and is not sent to PostHog. We keep it to run the service and fix what breaks. The screens and buttons in it are recorded only if you accept analytics. When the sign-up form fails we add one to a daily count, with nothing about you in it, unless you declined." },
        { p: "Separately, Vercel counts page visits without cookies and without identifying you. It also stops if you decline or your browser sends a privacy signal." },
        { p: "The full list of cookies and stored items is on the [cookies](/cookies) page." },
      ],
    },
    {
      id: "extension",
      title: "The Chrome extension",
      blocks: [
        {
          list: [
            'The extension reads a page only when you click "Save" or "Pin to Queue". It does not run in the background or collect anything as you browse.',
            "When you click, it takes the visible text, title and address of the current tab (up to 15,000 characters, with menus, ads, scripts and comments removed) so it can find the job listing.",
            "That text, the title, the address and the status you chose are sent over HTTPS to JobKompass, linked to your personal key, and saved to your account. An AI model reads the text to pick out the company and role.",
            "Your key and server address are kept in your browser's Chrome sync storage so you stay connected. Jobs you pin but have not saved are held in local browser storage until you save or remove them.",
            "The extension asks for access to all websites so it can work on any job board or careers page. It does not read or send a page unless you click Save or Pin.",
            "It contains no advertising or analytics trackers. You can cut its access at any time by removing your key on its Options page or uninstalling it.",
          ],
        },
      ],
    },
    {
      id: "tools-and-links",
      title: "The jk tool and shared links",
      blocks: [
        { p: "If you create a key for the jk command-line tool, any program holding that key can read and change the jobs and documents in your account. We keep a log of what each key did (the action, the time, the tool's name and whether it worked) so you can review it. Delete a key in Settings to end its access." },
        { p: "If you turn on a share link for a resume, anyone who has the link can view and download that PDF without signing in. Links do not expire on their own. Turn sharing off from the document's menu to stop it. We ask search engines not to list these links." },
      ],
    },
    {
      id: "retention",
      title: "How long we keep it",
      blocks: [
        {
          list: [
            "Your account, documents, jobs, notes and chats stay until you delete them or delete your account.",
            "When you delete your account in Settings, your sign-in is removed at once and the rest of your account data is removed straight after, normally within minutes. If you ask us by email instead, we delete it within 30 days. Either way we keep only the records we must keep for tax, payment disputes or legal claims.",
            "The account activity record is kept until you delete your account, and is in the file you get from Download your data.",
            "AI use records are kept until you delete your account. After that we keep only daily totals that no longer point to you.",
            "Billing records are kept for as long as tax and accounting rules require.",
            "Free resume generator queue entries are removed after one day. Password reset codes expire after 20 minutes.",
            "Messages sent through the contact form are kept until your request is handled and for our records afterwards, or until you ask us to delete them.",
            "The analytics cookie lasts up to one year and is removed as soon as you decline.",
            "Analytics events, if you accepted analytics, are stored under a random account id and not under your name or email. When you delete your account we ask PostHog to delete that analytics profile, its events and any session recordings. PostHog removes the profile within minutes and clears the events in its next scheduled clean-up, and its backups age out after that.",
            "Email change and verification codes expire after 20 minutes.",
          ],
        },
      ],
    },
    {
      id: "security",
      title: "Security",
      blocks: [
        { p: "All traffic between your browser and JobKompass uses HTTPS. Passwords are stored hashed, never in plain text. Access to the systems that hold your data is limited to the operator. No system is perfectly secure, so we cannot promise that a breach will never happen; if one affects your data, we will tell you as the law requires." },
      ],
    },
    {
      id: "your-rights",
      title: "Your rights",
      blocks: [
        { p: "Wherever you live, you can ask us to:" },
        {
          list: [
            "tell you what personal data we hold about you and give you a copy;",
            "correct data that is wrong;",
            "delete your account and its data;",
            "give you your data in a format you can take elsewhere;",
            "stop analytics, which you can also do yourself on the [privacy choices](/privacy-choices) page.",
          ],
        },
        { p: "You can do two of these yourself while signed in, under Settings, Your data. Download your data gives you a .zip with your account data as a JSON file and the PDF of every resume and cover letter. Delete account removes your account and its data for good, and cancels a paid subscription so you are not charged again." },
        { p: "Some records are stored under an email address and not under an account: a waitlist entry, contact form messages, and free resume generator use. Both tools cover those too once your email is verified, because typing an address does not prove it is yours. An email is verified when you sign in with Google, or when you enter a code we send you under Settings, Account. You can also change your email there the same way, with a code sent to the new address." },
        { p: `For anything else, or if you cannot sign in, email [${OPERATOR.email}](mailto:${OPERATOR.email}) from the address on your account. We may ask a question or two to confirm it is you. We answer within 45 days, at no charge. Someone you authorize in writing can make the request for you.` },
        { p: "We will not treat you differently for using these rights. If we turn a request down, you can reply to ask us to look again, and you can complain to your state attorney general or data protection authority." },
      ],
    },
    {
      id: "us-states",
      title: "Notice for California and other US states",
      blocks: [
        { p: "Several US states give residents specific privacy rights. We apply the rights above to everyone, whether or not a particular law covers us." },
        {
          list: [
            "Categories we collect: identifiers (name, email, IP address), professional and education information (your resume), commercial information (your plan), internet activity (pages visited, if you accept analytics), and the content you create.",
            "Sources: you, your browser, Google if you use Google sign-in, and Stripe.",
            "Purposes: those listed under \"How we use it\".",
            "We do not sell personal information and do not share it for cross-context behavioral advertising, and have not done so in the past 12 months.",
            "We honor Global Privacy Control signals as a request to opt out.",
            "We do not use sensitive personal information for anything beyond providing the service.",
          ],
        },
      ],
    },
    {
      id: "international",
      title: "If you are outside the United States",
      blocks: [
        { p: "JobKompass is built for job seekers in the United States and is run from the United States. Your data is stored and processed there, where privacy laws may differ from those where you live." },
        { p: "If the GDPR or UK GDPR applies to you, we rely on these legal bases: performing our agreement with you (running the service), your consent (analytics and tips by email, which you can withdraw at any time), and our legitimate interests (security, preventing abuse, fixing errors, and reminders, which you can turn off at any time). You have the rights listed above and the right to complain to your local data protection authority." },
      ],
    },
    {
      id: "children",
      title: "Children",
      blocks: [{ p: "JobKompass is for adults. You must be at least 18 to use it. We do not knowingly collect data from anyone under 18; if you believe a child has given us data, email us and we will delete it." }],
    },
    {
      id: "changes",
      title: "Changes to this policy",
      blocks: [{ p: "If we change this policy we will update the date at the top. If a change affects how we use data you have already given us, we will tell you by email or in the app before it takes effect." }],
    },
    {
      id: "contact",
      title: "Contact",
      blocks: [{ p: `${OPERATOR.name}, operator of JobKompass, ${OPERATOR.place}. Email: [${OPERATOR.email}](mailto:${OPERATOR.email}). You can also use the [contact page](/contact).` }],
    },
  ],
};
