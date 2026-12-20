# Folio

[Open the LaTeX studio](https://nothing0g.github.io/folio-latex/)

Folio is a personal résumé editor. Start with the fictional sample, open the project menu to import a .tex file or ZIP, or create a cover letter. The first load downloads roughly 95 MB of compiler data. Use a current desktop browser for the best experience.

## Project homepage

Folio opens on All projects. Press / to search names and tags, select rows for bulk changes, or start from a template. Use Import to bring in one or more Overleaf source ZIPs. Each ZIP becomes a separate project. The app has no direct access to Overleaf accounts. Open a project to compile its PDF. Use the house icon or Folio wordmark to return.

Tags, stars, archive and trash are local to your browser. Older projects without modification timestamps show Earlier. Moving a project to Trash does not delete its GitHub files. Use the Files and outline button to toggle the editor sidebar.

## Working on applications

- Press Ctrl + Enter to compile, or leave automatic compilation on. Download PDF saves the last successful result when the source is current.
- Use the project menu to duplicate a résumé for each job. Save named snapshots under History. Opening a snapshot creates a copy.
- Use Files to add images, styles and sections. Star the root document. Use the outline to jump between sections and Snippets for reusable content.
- Resume review compares common terms in a job description with extracted PDF text. It uses simple word matches and cannot predict an employer's screening decisions.
- Ctrl + F opens find and replace. Ctrl + Space suggests commands. Ctrl + / toggles comments.

## Storage and limits

Compilation happens in a web worker. The app stores projects, snapshots and snippets in this browser's IndexedDB. Optional GitHub sync uses a separate private repository named Nothing0g/folio-resumes. Click the cloud icon and use a fine-grained GitHub token scoped to only that repository with Contents read/write. Never embed a token in source or send it in chat. Select Remember this device on a personal browser to reconnect automatically after reload. The token is encrypted with AES-GCM using a non-exportable Web Crypto key stored alongside the ciphertext in IndexedDB. This avoids plaintext storage but does not protect against malicious JavaScript running on the same origin or someone using your browser profile. Use a dedicated trusted origin, restrict token access to your private storage repo, and disable remembering on shared devices. Disconnect and forget device removes the local credential. Revoke tokens in GitHub settings when retiring a device. Forks need to set their own private destination in sync.js and app.js. Use one tab at a time. Export project ZIPs regularly, especially before clearing browser data or moving devices. ZIPs contain source files only. Never commit private résumé data to this public repository.

This build provides pdfLaTeX and XeLaTeX with a subset of TeX Live. Some fonts and packages are unavailable. Import missing dependencies with your project or switch templates. Use trusted inputs. Imports are limited to 30 MB and compilation runs have a 45-second timeout.

## Build

Use Node.js 22.13 or newer with npm, curl and tar. Run `npm ci --ignore-scripts` then `npm run build`. Serve the resulting dist directory over HTTP, for example with `python -m http.server 8000 --directory dist`. Opening index.html directly does not support workers. The build downloads a pinned WasmTeX archive (435 MB) and checks its SHA-256 digest. The gh-pages branch contains the prebuilt site. To update it, publish the contents of dist with an empty .nojekyll file to that branch. Select gh-pages and / (root) as the Pages source on a fork.

## Private GitHub sync

Projects are stored as readable files under latex/<project-id>/ with a .folio.json manifest and the last successful PDF under pdf/<project-id>. Only the latest files sync. The history of pushes is retained by GitHub. Removing a project locally does not erase that history. Local snapshots, snippets and preferences stay on each device. The untouched starter is skipped.

Updates are queued after edits and checked on focus and every 45 seconds while visible and connected. If edits diverge, Folio keeps the remote and a local conflict copy. Download ZIP backups before discarding a copy. Leave your tab open until sync completes. Local edits made while disconnected will be checked on the next connection.

## Components and source

Folio uses [WasmTeX 0.1.1](https://github.com/bofeizhu/wasmtex), [compiler assets and license inventory](https://github.com/bofeizhu/wasmtex/releases/tag/assets-v0.1.1), [TeX Live](https://www.tug.org/texlive/), CodeMirror, PDF.js, fflate, Lucide, Inter and JetBrains Mono. The build copies respective licenses into vendor and tex/licenses.json. See packages.cjs for the extra package selection. All third-party materials retain their respective licenses.


## Tailor resume

Open **Tailor resume** from the project home, the editor sparkles button or Resume review. Load your own trusted Folio profile JSON once per browser. Paste the job description, check the suggested track and projects, then create a separate editable resume. The title is optional. If no track matches, choose one manually.

Matching uses local weighted phrases, skills and project text. Only profile material enters the LaTeX. Folio compiles candidates with pdfTeX, adjusting spacing or shortening bullet lists while preserving the selected entry counts. It requires a single PDF page with no reported overfull boxes or missing glyphs. This check applies to tailored drafts, not normal documents. Read the PDF before sending.

The profile is stored in local storage for the site path. Forget removes it from the current browser. The JD stays in tab memory. Generated documents include your contact information and follow normal project sync settings. Do not upload your profile to this public repository.

The private JSON format uses format "folio-resume-1", name, tracks and projects. Each track has name, terms (phrases), order (project IDs), head and shortHead (LaTeX through experience, with and without grades), caseStudy (boolean), and tail (skills through end of document). Each project has id, name, skills (array), tags (text), text (matching evidence) and source and case (LaTeX project variants with one item per line). Treat these files as executable LaTeX sources. Import only your own trusted files.


### Job links and company research
Use Paste JD for local-only matching, or start the optional **Folio Web Lookup** desktop helper. Choose Job link for a public HTTPS posting, or Title + company for SearXNG research. The optional lookup sends only the URL or company and title to the loopback helper on port 8768. Search requests go to external search providers. Check the retrieved text and source links in Resume review during this tab session. Snippets and comparable roles are context, not proof of hiring. A blocked or script-only page may require a pasted JD.

Mechanical and plant design roles use three experience entries and two projects. Technology and other tracks use two experiences and three projects. Candidate evidence is ranked locally. The compiler checks each draft before project creation. The helper is a separate Windows installation, not hosted on GitHub Pages.

### Outreach

Use **Outreach** on the projects page or the envelope in the editor. A newly tailored project remembers its role, company, posting URL and first matched project in this browser when available. You can also enter a role and company, paste a description or extract a public job link. Verify the recipient, application status, dates, evidence and links before use.

* Choose Cold introduction, After applying, Referral request or Networking & advice. For a referral after applying, check **I already applied**. Select a recruiter, hiring manager or employee. Add a personal opening if you have a genuine connection.
* Edit the email, LinkedIn message or connection note. Regenerate replaces edits for the selected channel. Templates and matching run locally with the loaded profile. No language model or mail account is required.
* **Save draft** keeps the contact, job details, chosen evidence ID and messages locally. Save before closing. The full JD stays in memory. **Tracker** can import up to 200 CSV rows from the downloadable template and export a spreadsheet of contacts and the latest saved messages. Imports skip existing contacts and invalid rows. Treat the CSV as private.
* Copy or export a draft, or open a composer. Gmail and Mail pass the recipient, subject and body to the selected service when clicked. Attach a PDF manually there. For an email file with the current one-page PDF, open the tailored project, wait for compilation, select **Include current resume in EML**, and download the EML. Draft handling varies by email client.
* After sending yourself, select **Mark sent**. Follow-ups appear in Tracker after five weekdays and then seven more. Use the original thread for replies. Set status to Replied, Interview, Closed or Do not contact to stop reminders. Reminders appear in Folio only. No inbox monitoring, contact discovery or automatic sending occurs.

Outreach entries and profile data use browser storage scoped by Folio path and stay outside project sync. Clearing site data removes them. Forgetting the profile does not delete separately saved messages. Remove those in Tracker. Run `node --test outreach.test.mjs` to check composition, scheduling, contact checks and CSV handling.

### Find people

Start the updated **Folio Web Lookup** shortcut and open **Outreach → Find people**. Enter a public job link or a company. Add a role and location for narrower results. India is the default location if the posting and input provide none. Select **I already applied** for post-application messages. Each selection creates a fresh draft. Save your existing work before switching contacts.

The optional local helper accepts the **people** action on its existing lookup endpoint. It reads the public posting when supplied and uses the local SearXNG instance to search public results for the employer, team, role, location and public job ID. Search providers see those terms. Queries and snippets may be reused in helper memory for up to an hour. The finder does not send the candidate profile or contact tracker. No LinkedIn sign-in, email verification service or paid enrichment key is required. Direct search links are available if providers are unavailable.

Profile titles and snippets are evidence of a possible match. Check current employment, location, and involvement with the vacancy yourself. Published work addresses require an employer domain match and a hiring context. A recruiting post may concern a different job. Source links are provided for review and addresses are never generated from a naming pattern. Picking a person with no email opens the LinkedIn draft. Saving a contact keeps the profile or source link with the local record. No messages or connection requests are sent.

### Optional work email lookup

Start the updated Windows **Folio Web Lookup** helper. Choose **Hunter setup** in Compose or Find people, open [Hunter’s API keys page](https://hunter.io/api-keys) and enter your Hunter Free key only on the local settings page at `http://127.0.0.1:8768/hunter`. Windows Credential Manager stores the key. Disconnect on the same settings page. The public app does not receive the key. No LinkedIn credentials are needed.

* **Find work email** sends the selected name, company or domain, and LinkedIn handle when available to Hunter. In Compose you can enter a full name and company directly. The finder requests only results Hunter labels valid. The helper checks the returned identity and company and labels inferred addresses separately. A valid mailbox does not prove who owns it or guarantee delivery.
* **Verify email** checks an existing address separately. Uncertain, catch-all and invalid results are not marked valid. The verification checks the mailbox only. Check the recipient before sending.
* Each check starts with a click. Finder verification is included. The helper checks the Free plan before new requests and reuses recent results for up to an hour in memory. The offer and limits are described in [Hunter Free](https://help.hunter.io/en/articles/11060999-what-s-included-in-hunter-s-free-plan) and the [API documentation](https://hunter.io/api-documentation/v2). No credits are needed to use the original public search.
* Saving a draft also saves its email check in the local tracker. CSV exports include the check. Your resume, message and tracker are excluded from provider requests.

### Local Qwen tailoring

Open Ollama and the Folio Web Lookup shortcut on the PC with the updated helper. In Tailor resume leave the local Qwen option selected. Qwen 3.5 4B chooses distinct projects from up to six profile matches. Qwen 3.5 9B selects skill and bullet priorities, conservative wording alternatives and profile emphasis. The browser only accepts bounded integer choices and builds LaTeX from the loaded profile. The preview before generation shows the preliminary standard ranking. Review the finished PDF for context and check the original profile for accuracy.

The helper sends a job excerpt and selected evidence to the local Ollama API on port 11434. It does not send these model requests to external providers. Public job lookup remains separate. Existing project sync settings apply to the final generated document. No model downloads or automatic startup are required by the site.

Skip AI to proceed immediately with standard matching. An unreachable helper, either missing model, a timeout, an invalid selection or an AI draft that cannot fit triggers the same fallback. Skipping stops waiting in the browser. A running local generation may take a little longer to finish. The source comment and Resume review identify the path used. Both paths must compile to one page without reported overflow or missing characters. Run node --test *.test.mjs to test the selection guards.
