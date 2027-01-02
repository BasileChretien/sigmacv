# Changelog

All notable changes to SigmaCV are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2027-01-02

### Security

- **Backups are encrypted on the server too.** The privacy notice says backups are encrypted and overwritten within 14 days. That was true of the copy kept off the server; the server's own nightly backups were readable by whoever could read its disk, and were kept by number, not by age. They are now encrypted as they are made, with a key the server does not hold, and deleted after 11 days. The nightly restore test still runs, on the encrypted file.
- **Next.js 16.4.3, zod 4.6.7 and nodemailer 10.1.7 close the advisories published in October (`npm audit`: 0 again).** Next.js 16.4.3 fixes three advisories published on 22 October. One concerns every app with at least one Server Action: a crafted request, sent without signing in, can hold the server's processor and stall the requests behind it ([GHSA-p3m5-59mp-jv5r](https://github.com/advisories/GHSA-p3m5-59mp-jv5r), high). SigmaCV has Server Actions (sign-in, sign-out and the objection route), so the site was exposed to it until this update, live on sigmacv.org since 4 November 2026; an installation that follows the releases is exposed until 0.5.0. The conditions of the two critical ones were not met: the image-optimizer code execution is a flaw in sharp below 0.35.5 on glibc Linux ([GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw)), and SigmaCV has shipped sharp 0.35.5 since 0.4.0; the other needs a `use cache` function ([GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr)), and SigmaCV has none. zod 4.6.7 fixes a check of an oversized list against a size limit that could use up the server's memory ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), high); SigmaCV checks with zod what owners and preview visitors send, behind the proxy's 10 MB body limit. nodemailer 10.1.7 fixes three address-parser flaws that could turn part of an address into a recipient it does not name (the first is [GHSA-8c8m-p3m8-cjg8](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8), moderate). A sign-in address passes Auth.js's own check first (no quotes, a single `@`), which narrows them, but the update does not rely on it. fast-uri 3.1.9 (inside the Prisma CLI) and two development tools, undici 8.12.3 and vite 8.3.5, are lockfile updates. These are the versions that closed the advisories; 0.5.0 ships these or later ones.

### Added

- **Other websites can show one section of a published CV, when its owner allows it.** A new address, `/p/<slug>/embed?section=publications` (or a narrative section's id), serves that one section for another site to show in an iframe: a university staff page, a lab website, a department's list of members. It is off by default. The owner allows it separately from publishing and from indexing, lists the sites allowed to show it or chooses "any website" (until then, none can), and loses it on unpublishing; a list of websites in use at that moment is kept for the next time, while "any website", which replaces the list, has to be chosen again; turning it off or unpublishing takes effect at once (a browser that has just shown it may keep its copy for up to a minute). The embed shows only what the public page shows, with the page's own year, work-type and open-access filters and an optional `limit` on Publications, and nothing of the header: no contact details, photo or overall figures (those beside a publication appear when the page shows them). The privacy notice describes it, including what SigmaCV receives about the visitors of the other website. Its footer says whose CV it comes from and links to the full page. It never appears in search results as a page of its own, and is indexed as part of the page that shows it only when the owner allowed indexing. SigmaCV does not record which sites show it, and the embed has rate limits of its own, so visitors of a busy page showing it do not use up the public pages' limit. Every other page of SigmaCV still refuses to be framed. The Publish menu has the switch, the list of websites, the section to show and the code to copy, in ten languages.
- **An email when new publications are found, for those who ask for it.** The opt-in email updates existed but could rarely say anything: only published CVs were checked while their owner was away, and each check erased what the one before had found. SigmaCV now also checks, once a week, the unpublished CV of anyone who turned the updates on and has an address to write to, and keeps what it finds until the email goes out or the owner opens the editor. The first check only records what the CV holds, so works that are not new are not announced as such. The email comes at most once a month, and only when something new was found. It lists what was added to the CV automatically as information that needs nothing, and gives separately the number of entries waiting for a decision. The editor offers the updates once, after its other prompts, as a plain question with two equal answers. They stay off unless the researcher says yes, and the account menu now states the terms in full rather than on hover. The unsubscribe and address-confirmation pages speak all ten languages.
- **The privacy notice says when SigmaCV updates a CV on its own.** A published CV is updated from the public sources about once a day; one that is not published, about once a week and only when the email updates are on. The notice now says both in all ten languages, with what is sent, the list kept for the emails, and that turning them off erases it.
- **A new CV comes with three next steps.** After the first import, the editor shows what is left to do: check the list, choose a layout, download. Each step opens the right place, and the first one names only what needs a decision. It replaces the one-line tip about entries that are not yours.
- **Taking part in Nagoya University's research study, from one panel the researcher opens.** SigmaCV is also the instrument of an observational study at Nagoya University Graduate School of Medicine on author-name disambiguation errors and on how researchers compose their CVs, approved by its Bioethics Review Committee on 2026-10-21 (No. 2026-0310). A "Research participation" item in the account menu and a small link at the foot of the editor open a panel with the study's five key points, the full approved information sheet, two unticked checkboxes and the study contacts. The first checkbox (18 or older, read and understood, agree) alone enables "Take part", and the server refuses a consent without it; the second, optional, covers future related research under a separate ethics approval. While taking part, the same panel says since when and which information sheet was agreed to, opens that sheet to print or save as PDF, downloads the consent record, and offers "Stop taking part", which deletes the research data, except that it may not be removable from results already aggregated or published. Every grant and every withdrawal is kept as an electronic record, which the account export includes. The consent text exists in Japanese and English, the two languages the committee approved: any other interface language shows the English text, with a switch to Japanese. On an installation where research logging is off, the editor link and the consent form do not exist, but anyone who already agreed can still open the panel from the account menu and stop.
- **The no-login limits can be raised for one event day.** A workshop room behind one university network is a single address to the rate limiter, so 30 previews an hour shared by the whole room blocked most of it. Eight optional server variables (`PREVIEW_MAX_PER_IP`, `PREVIEW_MAX_GLOBAL`, `PREVIEW_RENDER_MAX_PER_IP`, `PREVIEW_RENDER_MAX_GLOBAL`, `PREVIEW_THUMBNAILS_MAX_PER_IP`, `SEARCH_MAX_PER_IP`, `SEARCH_MAX_GLOBAL_PER_MINUTE`, `SEARCH_MAX_GLOBAL_PER_HOUR`) now set the ceilings of the ORCID preview, its editor's re-renders, the style thumbnails and the name search. Unset, the limits are the ones they replace. A value that is not a whole number, or is more than 100 times the default, is refused, and fails only the routes that variable limits: the others, sign-in and the signed-in editor keep working. The re-render and thumbnail values are for visitors who are not signed in; a signed-in account keeps its own limit. The runbook says how to set them the evening before and remove them the next day.
- **An ATIP-Avenir CV model.** The Inserm–CNRS young group leader programme publishes its CV template, so the model follows it: cursus, professional experience, grants as principal investigator, teaching, supervision, awards, learned societies, then the five main publications the online form asks for, in English (Atip-Avenir 2027 Guide for applicants and CV template).
- **The editor names what a CV model was checked against.** Under a model's description, the editor now links the funder's own documents the model was read against and gives the day. Once the funder's next rules are expected, it adds that they may have changed since. A model that has not been read against a funder's documents shows no such line. The four French funder models are the first to carry one.

### Changed

- **The Fondation ARC model was read against the 2027 post-doctoral call.** The foundation replaced its 2026 notice in December. It asks for the same CV, so the layout does not change, but it no longer accepts submitted articles in the publication list. The model's description and the document the editor links now name the 2027 call. The link the monthly check uses for the ANR's 2027 call follows the page to its new address.
- **Updates ask Crossref for less, and wait for it less.** A search for grants and one for peer reviews ran first, and the publications waited for one of them to finish. They are now one search, so the publications are asked about at once. A CV with ten works or fewer is asked about work by work, which is quicker, and deposits that Crossref cannot know (arXiv, Zenodo, OSF…) are no longer asked for.
- **A very large CV no longer holds up the site while its citations are formatted.** Formatting the citations of a 600-work CV takes several seconds of processor time, and every other request waited for it to finish. Lists of 30 works or more are now formatted on a separate thread. The citations themselves are unchanged. If very many are already waiting, a large CV gets a "try again in a moment" answer instead of joining the queue; the no-login preview then says so, and trying again within a few minutes normally does not start over.
- **A slow DataCite holds a sync up less.** Some syncs took 43 to 48 seconds instead of about 10. On those days DataCite, where datasets and software come from, needed 8 to 29 seconds to answer, and SigmaCV gave up after 12, asked again from the start, and gave up again. It now gives an answer 20 seconds to arrive before asking again, about 33 seconds at most in all, and reads the Crossref records it needs in the meantime. A CV that already has entries from DataCite waits 5 seconds at most and keeps them if no answer comes. The search goes on in the background for up to 45 seconds, and if it ends in an answer, the next sync within a week can use it. For a CV without such entries, as at a first sync, a search still waiting for its answer after 2 seconds is sent once more and the first answer is used, which shortens the longest waits.
- **Large CVs build much faster.** The preview of a researcher with 600 works took about 80 seconds, most of it spent asking Crossref about the same works four times over, one work at a time. Every Crossref question is now asked once, 100 works per request, and Europe PMC is asked the same way. Lookups that do not depend on each other now run at the same time. The Crossref records and the OpenCitations counts are asked for as soon as the works are known, instead of after every other source has answered, which takes about a third off an ordinary sync in a simulation with production response times. A slow Wikidata no longer holds the rest up either, and is given 12 seconds at most. Europe PMC's links to a work's data are asked for at that same early moment, not once the CV is built. Software Heritage, which gives a code repository's archive link, is given 5 seconds: when it was down, the sync of a CV with a repository it had no link for waited 37 seconds.
- **Nothing asks a researcher to take part in research any more.** The research-consent prompt opened on the first visit, and a banner asked again in every later session. The approved protocol forbids soliciting participants, so both are gone: the panel above, opened only by the researcher, replaces them. A consent given under the earlier notice (version 1) no longer counts, and can still be withdrawn from the account menu. Agreeing to the approved terms in the panel deletes what was logged under the earlier notice; logging then resumes under the new consent.
- **The server runs on Node.js 26 and Playwright 1.66.1.** The `playwright` npm package and the Docker runtime image moved together, to one version, as they must: a mismatch means the PDF renderer cannot launch Chromium. Since 1.64.1, Playwright builds its image on Node.js 26, the long-term-support line since 28 October 2026, so the image's build stage moved from Node.js 24 to 26 with it, and the app is compiled on the major it runs on.
- **The ANR model follows the 2027 "CV appels à projets".** Since the AAPG 2027 the ANR takes the CV only as a form on appelsprojetsrecherche.fr, and accepts no file. The model now drafts that form in its order: positions, teaching and administrative responsibilities, higher education, distinctions and funding, then publications, preprints, datasets, software and other outputs, all of them, since the ANR asks for the CV to be complete. It shows no metric, because the ANR bans the impact factor and the h-index, and it no longer shows supervision, which the form has no heading for. The French description now names the agency by its own name rather than "French National Research Agency".
- **FRM and Fondation ARC are two models.** One model covered both, but they collect CVs differently. The FRM's "Principal Investigator (PI) & Co-PI" CV is a form in its Synto portal, in English, which forbids impact factors, the h-index and other metrics: its model hides every metric and shows ten major publications and patents. Fondation ARC takes a PDF CV with no prescribed structure and asks for up to ten peer-reviewed publications separately: its model keeps the owner's own choice of metrics. A freeze request link that names the old model (`frm-arc`) now opens on the Fondation ARC model, whose layout it kept.
- **The privacy notice names the research study.** Its "Research use" paragraph now says that the study is run by researchers at Nagoya University Graduate School of Medicine and approved by its Bioethics Review Committee (No. 2026-0310), that taking part is voluntary and happens only in the Research participation panel, and what the study uses: the "mine / not mine" decisions and CV choices, with the public publication data of the participant and their co-authors. It says that names, email and ORCID iD are replaced with a research number and that the data, pseudonymised, stays personal data; that stopping, in the same panel, deletes the research data, except from results already aggregated or published; how long research data is kept; and that the information sheet and the consent record are in the panel. The data-controller paragraph adds that the study's research director, Dr Branko Aleksic of Nagoya University Graduate School of Medicine, is responsible for participants' research data under the approved protocol, and the recipients paragraph names the study team among those who use it, pseudonymised. That paragraph also says that the public sources are queried at every sync, including the automatic ones. In all ten languages.
- **The research study is open to those who choose to take part.** The Research participation panel, in the account menu and at the foot of the editor, can now be used. Nothing is recorded for research unless a person agrees there, and nobody is asked to. The panel and the consent summary now say, as the approved information sheet does, that data may not be removable from results already aggregated or published. Stopping also erases what a save was recording at that very moment. The privacy notice says what is kept after that: the records of the consent and of its withdrawal, until the account is deleted. The transparency page no longer says that research logging waits for an ethics protocol.

### Fixed

- **Visitors' IP addresses are no longer kept in expired request counters.** To limit abuse, SigmaCV counts requests, on the public pages under the visitor's IP address. Those counters stop mattering after an hour at most but were never deleted. They now go within about two hours, a failure to store one no longer writes the address to the log, and the privacy notice says in ten languages what is received, why and for how long.
- **Turning the email updates off erases their list for good.** If someone turned them off in the instant their email was being sent, a few identifiers of entries found meanwhile could be written back to the list that had just been erased. Only the date of the email is now recorded in that case.
- **Details that came from Crossref no longer disappear when it does not answer.** When Crossref was down or too slow during an update, a publication lost the journal, volume and pages Crossref had filled in, and a preprint lost its link to the published version, until an update at which Crossref answered. The CV now keeps both; when Crossref does answer, its answer still replaces them. The same holds for a publisher it gave for a book or a preprint.
- **A long list of peer reviews no longer hides a researcher's Crossref grants.** Grants and reviews are read together, 200 at a time. If Crossref failed partway through a longer list, a grant further down was missing from a first CV; the grants are now asked for on their own. One request to that search also gets 15 seconds instead of 12, as Crossref can take 13 or more.
- **Rare cases where a dataset or software deposit was listed twice, or stopped showing.** A deposit is now also listed once when DataCite does not answer and OpenAIRE files it under the other type, when DataCite lists a new version of it under another type, and when a CV that already showed it twice is updated while a source does not answer (while that is DataCite, only if both entries have the same DOI; otherwise once it answers). A dataset that becomes software no longer drops off the CV because the Software section is hidden: it stays where it was until that section is shown. A saved preset that showed a deposit through one of its two entries still shows it once they are one, and a deposit left out of a view stays out when its entry is replaced.
- **A dataset or software deposit you hid stays hidden when DataCite stops listing it.** When OpenAIRE still listed the deposit under the same DOI, its entry came in as a new one: a deposit you had hidden, or marked "not mine", showed again, and one that was the last of its section could be listed twice. The new entry now takes over from the old one, with what you decided about it.
- **An entry left out of a view stays out when it moves from Software to Datasets.** Leaving an entry out of the current view, or of a saved preset, was forgotten when its source changed its type from software to dataset, so the entry came back. In the same corrections, a deposit kept in its section keeps its place there, and a new version of a deposit no longer comes in hidden because an older version, still listed, was hidden.
- **Three rarer cases of a deposit shown against your choice.** A hidden deposit came back when OpenAIRE did not answer at the update where DataCite first left it out. A saved preset showed a deposit it left out when the CV listed it twice and the two entries became one. And an old setting could take an entry out of a view when it went back to Software.
- **www.sigmacv.org leads to the site.** The address had no certificate, so the browser showed a security error. It now redirects to the same page on sigmacv.org.
- **Entries stay in the order their owner gave them.** In Publications, Preprints, Datasets, Software and the other lists of works, an entry typed in or claimed could move at each update, and a dataset moved above another could go back below it. Entries a section already has now keep their order, and what an update adds goes where it did before. That includes a deposit OpenAIRE listed both as a dataset and as software, once DataCite lists it.
- **Opening the unsubscribe link of an email no longer turns the updates off by itself.** Some mail systems open every link of a message to check it, which could unsubscribe someone who never clicked. The link now opens a page with a button, and only the button turns the updates off. The unsubscribe button of a mail program still works directly. The pages these links open also no longer pass their address, which holds the link's code, to the next page of the site.
- **A deposit is no longer listed twice when it moves between Datasets and Software.** When it was the only entry of its section and a source then gave it the other type, it was listed in both. A CV that already has both entries showing is corrected at its next update.
- **An entry typed into Software stays on the CV.** When the sources also had software by the same researcher, the next update removed what they had typed into that section, without saying so. Entries removed that way do not come back by themselves and have to be typed again.
- **Hiding a dataset from the CV, or marking it "not mine", now holds when its entry changes source.** A dataset that first came from OpenAIRE and later also from DataCite took the DataCite entry, which forgot what the owner had decided and showed the dataset again. While DataCite does not answer, another version of a software deposit already on the CV ("v1.0" beside "v2.0") is no longer listed beside it either.
- **An edit made while a CV is being updated from its sources is no longer lost.** An update takes seconds, starts by itself when the editor opens on a CV more than 12 hours old, and runs every day for a published one. It then replaced the whole CV, with whatever its owner had changed meanwhile: a hidden entry, a "not mine", a new order, a text. Those changes now stay, on screen and in what is stored, together with what the update found.
- **Datasets and software from OpenAIRE come in again.** OpenAIRE removed the version of its interface that SigmaCV was calling on 6 November 2026, so it brought nothing to any CV, and the check for a copy already in a repository could not ask it. Both now use the current version.
- **The email updates read better in the nine languages other than English.** Some lines could be misunderstood: the French button "M'écrire" read as "write to me", the Italian "niente da fare" as "hopeless", and the Chinese, Spanish and Portuguese word for these emails also means the abstract of a paper. These and some smaller errors of grammar, tone and punctuation are corrected in the emails, the editor's offer and the account menu. No native speaker has read the text yet.
- **The link that confirms a notification address no longer contains the address.** It was readable in the link, so it could end up in server logs and browser histories. A confirmation link sent before this change stops working; the account menu can now send a new one to the same address. The menu also says so when the confirmation could not be sent, instead of "Confirmation sent".
- **The privacy notice names the email updates clearly in five languages.** In Chinese, Spanish, French, German and Portuguese it called them by a word that also means the abstract of a paper. It now uses the word for an email notification. What is sent, to whom and why has not changed.
- **A source that does not answer no longer removes its entries from a CV.** When DataCite was down during a sync, a CV that also had a dataset from OpenAIRE lost its DataCite datasets until the next good sync, and what the owner had decided about them (hidden, "not mine", order) with them. The same happened to the ORCID entries of a section that also had one typed in by hand. What the previous sync had brought from a source matched by the owner's ORCID iD is now kept until that source answers again. An entry the source really no longer lists still goes.
- **The offer of a public page appears after an export, as intended.** It waited until every first-visit message had been closed, so a new user who exported a CV almost never saw it. It now takes their place, once, and stays away when declined.
- **A sign-in that did not finish can be retried in one click, and says what happened.** A trip to ORCID that took more than 15 minutes, or whose page was reopened, ended on "Sign-in is temporarily misconfigured on our side", which was not true, with a button that only led back to the home page. The page now explains it, signs in with ORCID directly, speaks the browser's language, and tells someone who is signed in after all to open their CV. An objection to the automatic preview that fails, or is cancelled at ORCID, goes to its own page, which says that it was not recorded.
- **Links and labels that relied on colour or sight alone.** Links inside the citations of a public page and of the editor's preview, the "Made with SigmaCV" line, the preview's objection link and the Publish menu's promises link are now underlined: they were told apart by their colour only. Printed and PDF CVs look as before. The example CV on the home page is readable in the dark palette, and the account button's name for assistive technology includes the initials it shows. Automated WCAG 2.1 A and AA checks (axe-core) now cover the home page, the no-login preview, the editor and a public page on every pull request.
- **Journal names, abstracts, contributor roles, data links and preprint links from Crossref arrive again.** Crossref refuses the forms of request SigmaCV used for them, and each refusal was read as "nothing found". So missing journal names and abstracts were never filled in from Crossref, nor a thesis's title and year, no contributor role (CRediT) was read from a publisher's record, and a preprint was not matched to its published version through Crossref. A work Crossref did not answer for is now asked about again at the next sync, instead of being marked as checked for retraction.
- **An edit made while the editor is saving is saved too.** When a save took longer than a second and a half after such an edit, the automatic save skipped it, and the editor said "Saved." although the edit was stored only at the next change or a click on Save. The edit is now saved shortly after the running save ends, and "Saved." appears only once nothing is left to save.
- **CVs with more than 200 publications load again.** OpenAlex began refusing to go past the first 200 works for a caller without an API key, so the preview and the sync of anyone above that failed. SigmaCV now reads the list in a way that needs no key, and can use one (`OPENALEX_API_KEY`) for a larger daily allowance.
- **A scan of institution pages can no longer take researchers' own pages down.** The institution pages (`/i`, `/i/<ROR id>`, their reconciliation export and the organisation comparison) shared the public CV pages' rate limit, global ceiling included. ROR ids are a public list anyone can walk, so a scan of them spread over enough addresses could spend that ceiling and make every researcher's public page answer "Too many requests". The institution surfaces now have limits of their own (120 requests a minute per address, as before, and 1,000 a minute in all), so a flood on one cannot starve the other. (2026-09-08 panel, defect 7.)
- **An institution's OAI-PMH set opens only once five researchers are listed in it.** A set existed from its first member, and `ListSets` named every one, so anyone could find the institutions with one or two listed researchers and read who they were. The institution page linked the same set while its own figures were held back below five contributors. A `ror:<id>` set is now published only from five listed researchers, the same number as the page's figures. Below that, `ListSets` does not name it, a request for it returns no live record, no record header carries it, and the institution page says when it will open instead of linking it. Joining or leaving a set that is not published changes nothing anyone can harvest, so it moves no datestamp either (one that moved would tell a watcher of the institution page's count who had joined). When a set reaches five, every member's records gain it and their datestamps move. When it drops below five, every remaining member's records are deleted from it, so a repository harvesting the set removes them. The consent text for "List me under my current affiliation" says so in all ten languages. (2026-09-08 panel, defect 2.)
- **OAI-PMH harvesters learn what was withdrawn.** The endpoint said `deletedRecord=no` and kept nothing, so a repository or CRIS harvesting by deltas never learned that a researcher had unpublished their page, turned indexing off, left an institution set, taken a work off the page or deleted their account: it kept the copy, and the institution listing went on showing someone who had withdrawn. Each of those now leaves a deleted record (the identifier, the date and, in a harvest of a set the record left, that set), answered as `status="deleted"` to `GetRecord` and listed after the served records in `ListRecords` and `ListIdentifiers`, in the set the record left when the list asks for a set. The records are kept for 30 days (`deletedRecord=transient`); a harvester that comes back less often should harvest in full. The identifier carries the page's address, which carries the owner's name, so the privacy notice now says how long it is kept after an account is deleted, and why. (2026-09-08 panel, defect 3.)
- **Incremental OAI-PMH harvests receive only what changed.** A record's datestamp was the moment its CV row was last written, and the weekly re-sync writes every row (its lock alone did), so a repository or CRIS asking `/api/oai` for what changed since its last visit got every published CV back each time. The datestamp now moves only when what the endpoint serves for that CV changes: its CV record, a per-work record or its institution set, in either format. Two smaller faults went with it: an `until` given as a day (`until=2026-10-15`) left out everything stamped later that day, and `from=2026-10-01&until=2026-10-15T12:00:00Z` (two granularities) was accepted instead of refused as the protocol requires. A long harvest now resumes after the last CV it read rather than at a position, so a CV that leaves the list between two pages no longer makes the harvester skip another. Tokens issued before this change still finish their harvest. Each CV is re-sent once more after the deploy, at its first write. (2026-09-08 panel, defect 6.)
- **The citation in `llms-full.txt` names the current release.** The "How to cite" lines of [sigmacv.org/llms-full.txt](https://sigmacv.org/llms-full.txt), the description of the site written for language models, still cited v0.1.0: the steps after a release update the citation in the README, and that file was missed twice. It now cites v0.4.0, and a test fails when the README or that file names another release than the newest one with a DOI of its own.

## [0.4.0] - 2026-10-07

### Security

- **Next.js 16.3.8, a security release.** It closes seven advisories published on
  30 September 2026. Read against their own text, none of the conditions they
  name is met by the site as it runs in production: the image-optimizer request
  forgery
  ([GHSA-cjq9-62q9-8jv4](https://github.com/vercel/next.js/security/advisories/GHSA-cjq9-62q9-8jv4),
  high) needs remote image hosts to be configured, and none is; the two
  cache-poisoning flaws for pages built ahead of time need Pages Router pages
  ([GHSA-4jqv-mc3x-m676](https://github.com/vercel/next.js/security/advisories/GHSA-4jqv-mc3x-m676))
  or a catch-all page at the root
  ([GHSA-mcj8-r9mp-w47p](https://github.com/vercel/next.js/security/advisories/GHSA-mcj8-r9mp-w47p)),
  and SigmaCV has neither; the social-card one
  ([GHSA-f87g-xv8r-7p7x](https://github.com/vercel/next.js/security/advisories/GHSA-f87g-xv8r-7p7x))
  needs a webpack build, and SigmaCV builds with Turbopack; two more concern
  `use cache` and Draft Mode, which SigmaCV does not use. The seventh concerns
  the development server (`next dev`), which is how SigmaCV is developed: it
  does not touch the production server, and a developer's machine gets the fix by
  installing this update. The advisories do not publish the requests involved and
  none was tried, so this is a reading, not a test, and the upgrade is taken. One
  thing changes for visitors: `/%61bout`, the address of About with one letter
  written percent-encoded, is now answered with the 404 page, where 16.3.6 showed
  About. Longer addresses written that way (`/fr/%61bout`) were 404s already.
  The security policy sent with each page follows: such an address gets the 404's
  policy, and an address whose language or guide name is written percent-encoded
  (`/%66r/about`) still gets the page and its policy. Nine other packages move in
  the same update (docx, fast-xml-parser, vitest, jsdom, prettier and build tools).
- **Nine advisories against five dependencies, published between 18 September and
  6 October 2026, are closed (`npm audit`: 0 again).** **Next.js 16.3.6** fixes a critical
  remote-code-execution flaw in the renderer behind the social-card images
  (`next/og`, [GHSA-vcvr-r3jv-pc5j](https://github.com/advisories/GHSA-vcvr-r3jv-pc5j)).
  The advisory concerns pages that put visitor-supplied values into SVG markup or
  styles; SigmaCV's cards put no owner-supplied value into SVG markup, and the only
  value that reaches a style is a validated six-digit colour, but the cards do print a name, a headline
  and an affiliation their owner typed, so the upgrade is not optional. The mail
  library moves to **nodemailer 10**, the only line that fixes five address-parser
  and TLS advisories (the highest,
  [GHSA-v53p-9fqp-m79j](https://github.com/advisories/GHSA-v53p-9fqp-m79j), lets a
  long crafted address stall the server). Its one breaking change is to require
  Node.js 20, which SigmaCV already exceeds, and it ships its own types, so
  `@types/nodemailer` is dropped. **sharp 0.35.5**
  ([GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w), SVG
  decoding; SigmaCV decodes no SVG with it), **source-map-js 1.2.2**
  ([GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q), build
  tooling only) and **fast-uri 3.1.8**
  ([GHSA-hrr3-gc8f-f4qj](https://github.com/advisories/GHSA-hrr3-gc8f-f4qj), inside
  the Prisma CLI) are lockfile updates.

- **All known dependency advisories are closed again (`npm audit`: 0).** The mail
  library used for magic-link sign-in and digest mail moved to **nodemailer 9**,
  which closes a high-severity advisory with no fix in the 8.x line
  ([GHSA-p6gq-j5cr-w38f](https://github.com/advisories/GHSA-p6gq-j5cr-w38f)) and
  adds TLS-certificate validation, STARTTLS and header-injection hardening. Three
  further advisories reachable only through the Prisma CLI's own dependencies
  (`mysql2`, `deepmerge-ts`, and `fast-uri` — four host-confusion/SSRF advisories
  in the URI parser under the CLI's bundled `ajv`; none on a code path SigmaCV
  executes) are pinned forward via `overrides`.

- **Defence in depth on three small edges.** The OAI-PMH endpoint now caps a
  POST body itself (8 KB, streamed) instead of relying on the reverse proxy's
  limit, and accepts only the form encoding the protocol specifies; deleting an
  account also sweeps the persisted rate-limit counters keyed by that account's
  internal id; and the DBLP / Wikidata clients validate an ORCID (shape and
  check digit) before it is placed in a SPARQL query, rather than trusting the
  tolerant normaliser's pass-through of unrecognised input.

### Added

- **A FAQ entry on why an editorial role can be missing or out of date.** The FAQ now answers, in all ten languages, the question a researcher has when a journal role is not on their CV, or one they have left still is. Editorial roles come from a dataset collected around April 2026 and replaced about once a year, so a recent change waits for the next edition. A role can also be absent because the journal prints no ORCID iD for its editors (it then arrives as a suggestion to confirm, or cannot be attached at all), or because the dataset does not cover that journal. In every case the role can be added by hand in the editor. This reaches the researchers the note in the editor could not: someone with no editorial role in the dataset has no Editorial Roles section to carry it. The entry is the last one, so links to the existing entries keep working.
- **The date of the editorial-roles data is now stated.** Editorial roles come from Open Editors Plus, a dataset collected from journal websites and loaded about once a year, not read live like the other sources. Nothing on the site said so, so a role that started or ended after the collection looked like an error. The Transparency page now says, under "How often it refreshes", when the edition in use was collected (around April 2026) and that a new one is loaded about once a year. In the editor, the Editorial Roles section carries the same line above the roles that come from Open Editors Plus, with the reminder that you can add a newer role or hide one that has ended. In all ten languages.
- **Publisher policies now come from Jisc Open Policy Finder.** For each closed journal article in the Open access tab, the owner's sync asks Open Policy Finder, by the journal's ISSN, what the publisher allows: which version, where, after what embargo, under what licence and conditions. Its records are maintained (most updated in 2025–2026, against 2019–2022 for OA.Works) and cover journals OA.Works had nothing on, so more papers get a publisher's permission instead of relying on the law alone. Where a journal offers several routes, each paper is shown the one it can take today, for the place its deposit goes (a Zenodo deposit is never shown a route that allows only an institutional repository). A journal that has since become fully open access is not used for your older closed papers, whose terms were different. OA.Works remains the fallback for a journal Open Policy Finder does not know. Every line says which source it comes from, and an Open Policy Finder record links the journal's record there with the date retrieved, as agreed with Jisc: shown only to you in your editor, never on your public page or in a download (the JSON and RO-Crate exports and the account export leave it out). HAL is no longer counted as a "subject repository" when a policy names only that kind of place.
- **Each paper in the Open access tab now says which file to upload.** Under the deposit action, one line spells out the document in plain words: your own manuscript as accepted after peer review, without the journal's copy-editing and layout, and not the publisher's PDF; your manuscript as first submitted; or the publisher's PDF itself, when the licence or the policy allows it. The line follows the action's own choice of version, and is left out when the action itself is only "if your publishing agreement allows it". The sentence under the file line that says why the deposit is allowed is shorter: it gives the ground alone (the publisher's record, the law, the licence), since the action and the file line already name the version.
- **The clinical guidelines that cite your work, named where you write about it.** For each of your works PubMed indexes, SigmaCV now asks NIH iCite which clinical articles cite it and PubMed which of those are practice guidelines or consensus statements. A publication row in the editor shows "Cited in 2 clinical guidelines" with the guidelines in its tooltip, and the starter draft of a contributions section names each one, with its journal, year and PubMed link, so a reviewer can follow it. It is what a narrative CV means by a contribution taken up in practice, in one checkable line. Nothing is added to the CV itself unless you write it, nothing appears on a public page, and the anonymous preview makes no such call. Partial by construction: a guideline PubMed does not index is not seen, and the tooltip says so.

- **SigmaCV now checks whether a paper is already in a repository — HAL, Europe PMC, an OpenAIRE-harvested repository — before asking you to deposit it.** OpenAlex, whose word "no open copy found" was, misses deposits routinely: on one CV, 17 of 51 closed articles had a HAL record it did not know — 3 with a file (one since 2021), 14 notices without one — and Unpaywall saw none of them either. The owner's sync now asks the repositories themselves, for every paper of the Open access tab in one sync: HAL for all of them first, then Europe PMC and OpenAIRE for what HAL did not settle (budgeted, fail-soft, OpenAIRE with the configured access token). A copy with a file anywhere means the paper is open in a repository: it leaves both lists. A HAL notice without a file changes the HAL action to "Add the accepted manuscript to the HAL notice hal-…", linking the notice, with a note — a fresh deposit would duplicate it. A paper the check has not reached yet sits in a closed fold, "Papers not checked yet", by title only, rather than being called a paper with no open copy. Owner-only, stripped from every public surface like the rest of the worklist's inputs.
- **"Draft with AI" can read the call you are answering.** A new box under the provider fields takes the text of the funding call, job posting or programme guidance you are writing for. The draft then speaks to what that call says it assesses, in the call's own vocabulary, instead of a generic account of your work. The text goes to your own provider with the rest of the prompt, as reference material the model is told not to take instructions from, and is remembered in your browser only, so the same call serves every module of the document. Nothing changes when the box is empty.
- **An asterisk after the people you supervised, in your references.** The FRQ asks for it in its CV descriptif ("Nom, Prénom\*"), and the CV-FRQ layouts now do it: every co-author of one of your works whose name matches one of your supervision records gets an asterisk after the name, in the form the citation style prints ("Kaur, P.\*", "P. Kaur\*", "Kaur P\*"), in PDF, HTML, DOCX, LaTeX and Markdown alike. It is a switch in the Design panel, off by default; the FRQ layouts turn it on and hand your own setting back when you leave them. It is the one place SigmaCV matches a person by name rather than by identifier, because a supervisee has no identifier in the data and the names are the ones you typed yourself; the switch says so, and warns that a co-author with the same name would be marked too. It stays off while supervisee names are hidden, since the asterisk would reveal the relationship that toggle keeps off the page.

- **A second, folded list on the Open access tab: papers open at the publisher, to put in a repository too.** A paper that is gold, hybrid, diamond or bronze at the publisher is not in a repository yet, and a French researcher's HAL still expects it. Under "Papers open at the publisher — put a copy in a repository too", closed on every visit, each such paper gets the same three-line row as the first list, with its ground: the work's own licence ("Allowed by the work's licence (cc-by): the published version." — the form takes that licence, and the file is the publisher's PDF), else the publisher's record, else a statutory right whose delay has run. Green papers are left out: their copy is in a repository already. A bronze paper with no licence and no right is not listed. The chips on the publication rows stay with the first list.
- **The CV-FRQ document looks like the FRQ's, and says how long it is.** The FRQ template has no personal statement outside its three sections and the FRQ never asks for a figure, yet the layout still printed the header summary and headline above the sections and would have carried the research-summary block if the owner had metrics on. The CV-FRQ and Tri-agency layouts now leave the headline and summary off the page (`display.hideHeaderSummary`, cleared by any other layout and by the reset; the owner's text is untouched), hide the research-summary block, and set letter paper, the size FRQnet's presentation standards fix for every attachment; the owner's own paper size and block placement are kept aside and come back with the next layout that does not set them, or with the reset. Those standards also fix the typography (2 cm margins, Times 12 point, single spacing), so a page holds about 3,400 characters: each prose section's editor now shows "≈ n pages" beside its character counter, and the CV-health panel adds "≈ 5.4 of 6 pages" for the narrative sections together, turning to a warning past the layout's limit (6 in French, 5 in English, carried as `display.pageLimit`). The estimate describes the funder's Word template the text is pasted into, not SigmaCV's preview.
- **Each closed paper says where to deposit it, on its own row.** In the editor's Content tab, a journal article with no open copy found now carries a small chip — for example "Deposit in HAL", or "Deposit in HAL if allowed" when the publisher's record allows no deposit outright — that opens the Open access tab at that work's row, where the reason, the DOI to copy and the policy notes live. The chip reads the same routes and the same record as the worklist and follows the same paper-or-current-affiliation choice, so the two never disagree; it exists for the owner only, and the no-login preview shows none.
- **A narrative layout no longer opens on a blank page.** Applying the CV-FRQ, the Tri-agency CV or the R4RI showed three or four empty prose sections and hid every list, and a prose section with nothing in it is not rendered, so the preview went blank and a reader of the editor asked where the sections had gone. Each empty prose section the layout shows is now pre-filled with a starter draft written from the owner's own entries, in the CV's language, with square-bracket prompts where the owner has to write: the background section lists education, positions, recognitions and funding; the contributions section carries up to ten numbered stubs, each with the period, an audience slot (A / B / C), a role slot, an impact slot and a plain-text reference, seeded from the most cited publications and the most recent datasets, software, patents and trials; the people section lists supervision and teaching records; the community and society modules list the relevant service records. A section that already has text is never touched, an empty one also offers the draft on demand from a button, and the freeze and snapshot paths never pre-fill, so a frozen document cannot carry a scaffold.
- **The CV-FRQ guide and the French example link to the official documents, in plainer words.** Both pages now list the FRQ's own pages, instructions and Word templates in each language, and the federal Tri-agency CV pages (CIHR, SSHRC, NSERC), under an "Official documents" heading; guides gain a `links` block for this. The copy of both pages was rewritten by hand: shorter sentences, no dashes, no groups of three, one claim per sentence, in all ten locales of the guide.
- **A guide to the Québec "CV descriptif", and a French example of one.** A librarian at Université de Montréal, fresh from presenting the format to her faculty, asked how SigmaCV shows impact in a narrative CV and whether it could share an example. The new guide "The FRQ narrative CV (CV-FRQ): how to prepare it" (ten locales, French and English hand-written) sets out what the Fonds de recherche du Québec instructions actually require — three sections under the FRQ's headings, six pages in French or five in English, up to ten contributions each with its period, audience A/B/C, role and impact, names in bold and an asterisk after each supervisee — and answers the impact question the way the FRQ's own text does: a claim is proved by a chain the reader can follow (output, what it changed, where that change is recorded), never by a citation count. The example gallery gains its first non-English page, a fictional early-career clinical pharmacologist's CV-FRQ in French: ten contributions from a hepatotoxicity signal that reached a product monograph and a regulator's safety communication, through a ministry memorandum and an open dataset, to a radio column that honestly claims no measured effect — every person, institution, drug, journal and DOI invented, the page chrome now following the example's language. The country-formats guide links to the new one, and an example's URL is no longer rewritten under a locale prefix it does not have.
- **The Québec "CV descriptif", and the Canadian model says what it is.** The Fonds de recherche du Québec has required a narrative CV in its competitions since 2025-2026 — three sections under the FRQ's own headings, no word limit, six pages in French or five in English, written in the FRQ's Word template and attached as a PDF to the FRQnet form, which collects education, employment and languages itself. SigmaCV had no Québec layout at all, and its one Canadian model was called "Canadian Common CV" and sent applicants to the CCV portal — the portal the federal agencies are retiring competition by competition in favour of the Tri-agency CV. Two FRQ models join the catalog (French and English, because the page limits differ), each exactly the three FRQ sections — "Parcours et compétences", up to ten "Contributions et expériences les plus importantes", "Activités de supervision et de mentorat" — with the headings verbatim from the FRQ instructions and nothing else shown, so the narrative-evidence panel does the work of linking each contribution to a real entry. The federal model is renamed "Tri-agency CV (CIHR · NSERC · SSHRC)" and its text now says the CCV is being replaced, with the same persisted id so existing snapshot and freeze requests keep resolving. The catalog count reads 61 everywhere the site quotes it (it had said 58 through two additions).
- **Entries keep the link ORCID records for them.** ORCID stores a URL with every activity — the team page behind an affiliated-researcher membership, a society's member listing, an award announcement, a department's staff page — and SigmaCV read every other field of those records and dropped that one, so a membership that pointed somewhere on ORCID pointed nowhere on the CV. Every entry built from an ORCID affiliation (employments, education and qualifications, distinctions, memberships and services, invited positions) now carries it as `meta.entryUrl`, and it is shown beside the entry: on screen and in the PDF as the link's host ("· neuropresage.fr"), styled like the institution's ROR link and sitting next to it on a Positions record's sub-line; in DOCX, LaTeX and Markdown as the whole URL in parentheses, since a printed CV cannot be clicked; and, for positions and education, as schema.org `url` on the published page's JSON-LD. It is the ENTRY's link, distinct from the institution's homepage that ROR resolves and that already sits behind the institution name — the two appear together, never nested. Only a plain http(s) URL is kept (ORCID accepts whatever the record holder types), and every renderer revalidates it. Every one of those rows gains a "Link (URL)" field in "Edit details" (ten locales) that overrides the recorded URL and reverts to it when cleared, like the role, department and institution fields beside it; the source value keeps refreshing underneath on every re-sync. The panel itself now reaches those sections at all: it was gated to Positions and Education, so a membership, an invited role or an award could only be hidden or reordered. Service & Memberships and Invited Talks are built exactly as Education is, so they get the same fields; an award’s line is a point-in-time form with no structured role or range behind it, so it is edited as one line of text plus its link — the structured fields would have rewritten "Fellowship, Royal Society (2019)" as "Royal Society".

- **Each closed paper in the worklist names one place to deposit it, and why.** The rights lines said what a researcher may do with a closed paper but not where to put it — and the choice between a funder's repository, HAL, an institutional repository and Zenodo is where most people stop. Under each closed journal article the owner worklist now gives one action: a verb, a link to the destination's deposit form and a one-clause reason ("Deposit the accepted manuscript in HAL — because of your affiliation on this paper (France)"), with the other places and ShareYourPaper behind a disclosure and a Copy DOI button for the form (ten locales). The order is the rule, never a score: a funder repository SigmaCV has confirmed for a funder the work names (NIH → PubMed Central through NIHMS and Wellcome → Europe PMC plus, each noting that a co-author may already have submitted it), then HAL, Zenodo or arXiv when OpenAlex lists some of the owner's works there, then the national repository of the affiliation country (France → HAL), then any other repository OpenAlex lists their works in — after the national one, because a co-author's institutional repository reaches that list as easily as the owner's own — then Zenodo, open to anyone. Those repositories come from two polite-pool OpenAlex calls in the owner's own sync (the repository-typed sources their works are located in; indexes, data platforms and preprint servers other than arXiv excluded; HAL portals merged into HAL; at most three kept as names and links, the counts that ordered them not stored), sharing an eight-second budget, refreshed weekly and never run for the anonymous preview. The routes follow the affiliation printed on each paper; an owner whose current affiliation is in another country can switch to it when that changes an action. The action's words never go beyond the publisher's record shown above it: the version the policy allows; with no record, the accepted manuscript "if the journal's policy allows it"; "only if your publishing agreement — or a right shown above — allows it" when the record allows no deposit or names only other kinds of repository. Under it come the licence and a still-running embargo to set in the form (Zenodo's form preselects CC BY), and where the publisher's DOI goes — for Zenodo, under related works; for HAL, into the box that fills the form in from it (HAL ignores a DOI passed in the link). Nothing here reaches the public page, an export or the harvest, and a click sends one cookieless analytics event carrying the route's kind only. Tables and their sources: `docs/DEPOSIT-ROUTES.md`.
- **Closed papers show what their publisher and the law allow for self-archiving.** The owner worklist listed each countable work with no open copy found beside a link to search the journal's policy, and stopped there: a researcher still had to find out whether the accepted manuscript could go in a repository, when, and under which licence, and had no way of knowing that the law of the country on their affiliation might grant a right the publishing contract does not. Each closed journal article now carries, in the editor only, the publisher's self-archiving policy as OA.Works records it — which versions, where, the embargo with its end date for that article, the licence of the deposited copy, the statement the publisher asks to include (quoted verbatim), the date OA.Works last updated the record and the date SigmaCV retrieved it — and, for the country printed on the owner's affiliation on the paper, the statutory rule that may also apply: France's article L533-4, Germany's § 38(4) UrhG, Austria's § 37a UrhG, the Dutch Taverne amendment and Belgium's article XI.196 under journal articles, Bulgaria's article 60(2)–(4) under works of scientific literature from 2021 on, Spain's repository-deposit requirement under works from 2022 on, and Japan's national policy under works from 2025 on — a rule is never shown under a work its year or type already rules out, and a country whose law gives the author nothing is simply not listed. Each rule is dated and linked to its text or to guidance, under one disclaimer: records age; the statutory conditions (public funding of the work or of the institution, the journal's periodicity, co-authors' agreement, the discipline) cannot be read from metadata; a signed agreement may allow more or less than the journal's general policy; and this is information, not legal advice. The lookup runs only in syncs of the owner's own document — the manual sync, the first visit to the editor and the scheduled re-sync of a published CV — never in the anonymous preview: one call per closed article, one at a time, at most 40 per sync, and a record less than seven days old is not asked for again. None of it reaches the public page, a public download, OAI-PMH or a frozen version; the owner's own JSON export and account export keep it.

- **Guides lead to the product.** Bing's report of 2026-09-15 put the site's reach where nobody had looked: Copilot cited SigmaCV about 340 times a day in September, three quarters of it on three guides (how to write an academic CV, its Chinese version, how to list publications), against about five Bing clicks a day and tool pages cited a handful of times. A reader arriving on a guide from an AI answer found no way to try the product short of the header. Every guide now ends with the "see it first" box (name or ORCID iD, no account) between the FAQ and the related links, under a prompt of its own in ten locales — "Now see the CV the public record builds for you". The homepage's "before you sign in" prompt stays where it has a sign-in card to sit beside.
- **Public CV pages always carry a search description.** A page whose owner wrote neither a headline nor a summary had no `<meta name="description">` at all (three live pages), and a one-word headline ("PharmD") was the whole snippet (two more) — so search engines wrote their own from the page body, usually the contact line. The description now falls back to a localized line built from what the page already shows — the name, then the short headline the owner did write or the latest visible position: "Basile Chrétien, Assistant Professor, Nagoya University — academic CV on SigmaCV, built from open research data (ORCID, OpenAlex)." Headlines of 25 characters or more stand alone as before; no gated field is ever used.
- **Six more funders' open-access policies, and NIH confirmed.** The worklist's funding section said "SigmaCV has no policy record" for researchers funded by the SNSF, Formas, FCT, the DFG, JSPS or JST; each is now recorded from the funder's own site, read on 2026-09-15 — the SNSF (no embargo for articles from projects submitted from 2023, CC BY, rights retention), Formas (immediate open access for calls from 2021, CC BY), FCT (no embargo for funding whose application period ends after 7 February 2025), the DFG (open access requested, not required), JSPS (KAKENHI calls from fiscal 2025: papers and underlying data in a repository immediately after publication) and JST (peer-reviewed articles and their data from projects in 2025 calls in its Strategic Basic Research Programs and FOREST: posted immediately; otherwise articles within 12 months). NIH's entry, which NIH's sites had kept from automated reading, was confirmed in a browser and now links the page its old address redirects to. AMED stays out: no open-access policy page was found on its own site.

- **Owner worklist: "Affiliations & open access" — an editor-only, collapsed panel that helps with the record and judges nothing.** The researcher-first half of reconciling a CV with an institution's record. In the editor's Content region (never on the CV, the public page or any export) the owner sees: (a) current positions whose organisation has no ROR record ("add it on ORCID or pick it in the editor"); (b) works dated during a position they are listed under — the ROR ids they consented to on the institution page, and only those; no lineage folding, which the institution page does and prints — whose affiliation on the paper, as OpenAlex indexes it, names none of those institutions, grouped by the ROR the paper _does_ carry; OpenAlex works with no affiliation data — no institution on the owner's authorship, or none with a ROR id — sit in their own bucket ("missing data, not a missing affiliation"), never in the first, and works from other sources (datasets, conference papers, claimed DOIs), which never carry that data, are counted on one line and not checked; (c) the countable works with no open copy found, each with one of four labels derived only from stored fields (open with a Creative Commons licence / open with another or unknown licence / no open copy found / not determined), a link to the journal's self-archiving policy on Open Policy Finder (by journal name — no ISSN is stored — pointing at the site root with the name in a search parameter, since the deep-link pattern could not be verified), and, as context only, the funder names printed on the work — no mandate, no route, nothing that says a policy applies. No heading carries a count or a share, and there is no open-access breakdown — actions, never states; every row jumps to the entry; the panel is absent when there is nothing to show and in the no-login preview. The vocabulary is enforced: a test fails the build if any of the panel's strings, in any of the ten locales, says compliant, non-compliant, overdue or violation (or their translations). No new export: the owner freezes a version as today.
- **OAI-PMH: an OpenAIRE-Guidelines format (`metadataPrefix=oaire`) beside Dublin Core.** The endpoint only ever spoke `oai_dc`, whose per-work records name creators as strings and carry the owner's ORCID on the CV-level record alone — a CRIS or OpenAIRE could not match a harvested work by identifier. `ListMetadataFormats` now lists `oaire` (OpenAIRE Guidelines for Literature Repositories v4: `oaire:resource` with DataCite kernel-4 elements and COAR vocabularies), and `GetRecord` / `ListRecords` / `ListIdentifiers` honour it for the CV-level and the per-work records; anything else is `cannotDisseminateFormat`. Per work: the owner's ORCID as a `datacite:nameIdentifier` on their OWN author entry (located by the identifier-derived author position, never by name) and on nobody else's — co-author ORCIDs stay out, as they are stripped from the public projection; the DOI; `dateType="Issued"`; a COAR resource type from the CV's own routing then the CSL type (preprint / dataset / software / journal article / conference paper / … / other); a COAR access right derived honestly from the stored open-access determination (`open access` when OpenAlex found an open copy, `metadata only access` when it found none — never "restricted", which the data does not know, and no compliance state anywhere — omitted when undetermined); the reuse licence when the stored slug is a known Creative Commons licence; venue, volume, issue and page range as `oaire:citation*`; and the CV page as a related identifier. A work without a DOI is identified by its own entry's URL on the public page (`identifierType="URL"`), never an invented identifier. No per-work affiliation: the owner's affiliation on a given work is not public, and a current affiliation is not a historical one — the self-declared current affiliation rides the CV-level record's creator instead, as a plain name, and only when the owner also opted into "list under my current affiliation" (the same consent that gates the `ror:<id>` sets). A review report (OpenAlex `peer-review`) and a pre-registration are "other": the v4 vocabulary has no concept for either (COAR `c_ba08` is a _book_ review). `oaire:version` and funders are omitted (unknown / not stored yet). Both record kinds validate against the XSDs OpenAIRE hosts for the format. Resumption tokens carry the format, so page 2 of an `oaire` harvest is still `oaire` (an `oai_dc` token is unchanged). The consent gates are untouched — published + indexable, sets by opt-in — and no field appears in `oaire` that the public page or its `.json` does not already expose; the `oai_dc` output is byte-identical to before (regression-tested). The indexing consent copy (ten locales) now says "in Dublin Core or OpenAIRE format", and `docs/OPEN-SCIENCE.md` describes the format.
- **"Show me on my institution's public page" — a fourth, separate consent, pinned to the institutions you tick.** The existing affiliation listing follows the first current position on every save, so a consent given at one university would silently re-attach to the next. The new consent stores the ROR ids the researcher ticks among their visible current positions (name + ROR id in the picker, dual appointments included), is validated against the stored CV (an id that is not a current affiliation is refused), and is never moved: when a consented affiliation ends, the consent for it lapses — not shown, and the editor asks again ("Your current affiliation changed: confirm whether to be listed under …") rather than re-attaching it. The editor says "You are listed under X"; withdrawal is possible in every state and purges the cached institution pages at once; turning indexing off or unpublishing clears it, exactly like the affiliation listing. The consent copy states what appears (name, ORCID iD, current position and the works the public page lists; you are counted in the page's figures — how many researchers list it, and their works' open-access status — and where OpenAlex's record and yours differ, only counts are shown), that listing is voluntary and absence means nothing, and that withdrawal is immediate — in ten locales; the privacy notice gains the matching sentence and the GDPR export carries both new fields. With several current affiliations, ticking the toggle only opens the picker — nothing is consented until an institution is ticked (with one affiliation, one click consents to it, and the copy names it). A lapsed id is always shown in the editor with its own Remove, is kept when a new affiliation is ticked, and resumes if that affiliation becomes current again; deleting the account purges the cached institution pages too. (The public institution page itself ships separately; this is the consent it reads.)
- **Institution pages: `/i` and `/i/<ror>`, counts only** (the OpenAlex table's open share came later — see above)**.** Every institution at least one researcher chose to be listed under (the existing "list me under my current affiliation for repositories" opt-in) now has a public page in ten languages: its canonical name, its ROR record, "N researchers list this affiliation", a link to the OAI-PMH `ror:<id>` set, and an "About this page" block stating who the controller is, that the institution is a reader that receives nothing and instructs nothing, that listing is voluntary and absence means nothing, and that SigmaCV does not rank, score or compare researchers (with a link to the FAQ on request links). No roster, no per-person column, no ratio, no score — and no OpenAlex or other external call at request time: the page reads the database only. An id that is not ROR-shaped, or a ROR nobody is listed under, is a 404 with a short negative cache; both pages share the public CV pages' rate limit (a rate-limited hit is served as a `noindex, nofollow` notice); the sitemap lists the index and each listed institution with hreflang alternates; a schema.org `Organization` (ROR IRI as `@id`, the OAI set as `subjectOf`, never `employee`/`member`) is embedded. The institution's public name is **ROR's own record**, written into a new `Institution` table during sync for every ROR that resolves on a position — never text from a CV, since an owner can put any string beside any ROR id on a manual position; with no record yet the page, the index, the sitemap, the JSON-LD and the OAI `ListSets` set name all say `ROR <id>`. A page with a single listed researcher is served but `noindex` and left out of the sitemap (it would be that person's affiliation under the institution's name in search results). The listing opt-in's copy now says the count is public on the institution page, and the privacy notice states that per-institution count as a purpose (one sentence each, ten locales) — no other consent copy changes.
- **OAI-PMH harvesting is now disclosed, per-work, and institution-listable by opt-in.** Resumption tokens carry the list's `set` / `from` / `until`, so page 2 of an institution-filtered harvest can never widen into the whole repository; "current affiliation" means the first visible position with no end year; the set name is the institution's canonical name (never one owner's rename), denormalised beside the key so `ListSets` reads two columns; record- and set-bearing answers are `private, no-store`; a standing opt-in can always be withdrawn.
  The `/api/oai` endpoint was gated on the search-indexing consent, whose copy
  only ever said "Google" — one Dublin Core record per CV was a stretch of that
  consent, and an institution-keyed set would have been systematic processing
  the researcher never agreed to. Three things ship together and none without
  the others. (1) **Disclosure:** the indexing consent (toggle body + tooltip,
  ten locales) now says an indexable page can also be harvested by open
  repositories and aggregators through the OAI-PMH endpoint, and that listing
  under your institution is a separate choice; the privacy notice's recipients
  paragraph names OAI-PMH harvesters (repositories, CRIS systems, aggregators)
  as recipients and the affiliation listing as opt-in; `docs/OPEN-SCIENCE.md`
  states the consent model. (2) **"List me under my current affiliation for
  repositories"** — a new per-CV opt-in in the Publish panel, off by default,
  separate from indexing (which it requires: turning indexing off, or
  unpublishing, turns it off), offered only when a visible current position
  resolves to a ROR institution record (otherwise disabled, with the reason).
  The ROR key follows the CV: it is re-derived from the first visible current
  position — the same rule as the public JSON-LD affiliation — on every save,
  sync, re-sync and publish change, and clears when that position disappears.
  Included in the GDPR data export. (3) **Per-work records and `ror:<id>`
  sets:** every indexable CV now also yields one `oai_dc` record per work its
  public page lists (`oai:sigmacv.org:<slug>/w/<itemId>`: DOI, title, creators
  as on the page, year, venue, the CV page as `dc:relation`, the page's licence)
  — exactly the page's selection (per-view exclusions, "peer-reviewed only",
  the publications cap, the owner's preferred publication name) minus every
  retracted work, listed or not, so a harvester never ingests a retracted work
  as a fresh record. `ListSets` lists one set per institution with an opted-in
  researcher, named "Researchers listing <org> as current affiliation" and
  described as self-declared — never as institutional output; `ListRecords` /
  `ListIdentifiers` accept `set=ror:<id>` and return only opted-in CVs, whose
  CV and work records carry the `<setSpec>`. A non-indexable CV never appears
  in any verb. Resumption tokens stay offset-based (cut at CV boundaries); the
  optional `completeListSize` / `cursor` attributes are omitted rather than
  misreported now that a page's record count is not its CV count.

- **Freeze in this shape + stateless request links.** The Versions panel can freeze a version in the layout of any of the 59 CV models (applied to a copy — the live CV is untouched) and as one of two freeze-time presets: the assessor's **reader view**, or a new **hiring-panel** preset (contact details on, academic evidence marks and metrics off). An institution, funder or recruiter can ask for exactly that with a plain link to the editor (`/cv?freeze=<model>&preset=reader|hiring&label=…&by=YYYY-MM-DD`, documented in the FAQ): the editor shows what the link asks for and offers the one-click freeze. No account, no server record of who asked — the query is parsed in the researcher's browser only and the researcher sends the frozen link. A request can never switch on metrics, career context or supervisee names; a hiring-panel version also closes the reader view on itself, and a model freeze starts from the model's own list settings. New `institutional-assessment` CV model (HCERES / REF-style dossier).
- **Assessment-grade frozen versions.** A frozen version now stores the provenance ledger computed on the owner's document _before_ the frozen copy is stripped of its attribution signals (a ledger derived afterwards under-reported DOI-claimed and name-matched entries and could never be recomputed), plus a SHA-256 content hash of the frozen document's public projection, shown in the frozen page's banner and a `sigmacv:content-hash` `<meta>`, so a reader can record exactly which version they assessed and two readers can check they hold the same one. The owner can freeze a version **as the assessor's reader view** (a one-time choice at freeze time, fixed for that version, made with the same explicit inventory of toggles as the living-page opt-in): the reader preset is materialised into the frozen display, so the frozen page, its ledger and its hash all describe the reader view (evidence marks on, retracted works visible). On any reader view, live or frozen, the ledger's "retracted works shown" line now follows the view instead of the owner's hidden-retracted setting. A frozen page also honours `?view=reader` when its frozen display allowed the reader view, exactly like the living page.
- **Trust marks and identifiers now survive the file boundary (export parity).**
  What the HTML/PDF showed as badges, chips and links reached the DOCX, Markdown,
  LaTeX and JSON Résumé exports — the formats employers and committees actually
  receive — either not at all or with the substance stripped. Under the SAME
  display toggles (nothing appears in a file that the toggle hides on screen),
  every export now carries, per item: the institution-verified mark as a plain
  **"(verified by <org>)"** / "(verified via ORCID)" clause after a position,
  degree or award (Design → "Mark positions & education confirmed by the
  institution via ORCID"); the aggregated **Research areas** as one labelled
  keywords line (Design → "Show research areas (top fields)"; `interests` in JSON
  Résumé); and a research-software entry's **source-code repository URL**, version
  and licence (plus the Software Heritage archive link when "Show Software
  Heritage archival status on software items" is on). The **ATS** template — whose
  stylesheet blanks every badge for parser safety — prints the verified clause as
  plain text on the entry, the research areas as one plain line instead of chips,
  and keeps the software details line with the repository URL spelled out. The
  **DOCX** export now honours the ATS template too: one labelled contact line per
  field ("Email: …", "Phone: …", localised), and never the charts or the
  authorship table, whatever the summary toggles say. The NIH biosketch and the
  ERC / MSCA / NSF / JSPS grant CVs carry the verified clause on their position,
  education and award lines too. Per-item marks only — no export prints an
  "N of M verified" share or a percentage beside "verified" (guarded by a test
  that requires every "verified" to sit inside one per-item parenthetical). When
  the owner has rewritten a line or renamed the institution and their text no
  longer names the asserting organisation, the clause (and the badge tooltip)
  falls back to "verified via ORCID" rather than re-revealing the employer they
  wrote out.
- **Reader view: recipient notice, print-visible legend, and supervisee
  minimisation.** The assessor "Reader view" banner now carries a four-sentence
  notice addressed to whoever reads the page for assessment — the owner published
  it to present their own work and any assessment use rests on the reader's own
  lawful basis; co-author and supervisee names are third-party data, not a licence
  to profile those people; "Retracted" is a fact taken from Crossref / Retraction
  Watch, not a misconduct finding; a missing career-context section or an absent
  source is not evidence of absence — followed by a key (at most six lines) built
  from what that page actually shows: the per-entry provenance mark with the
  source names on the page, a line for an owner-entered mark, and the Verified /
  Retracted / OA badges and the RCR / FWCI / clinical-citation pills, each only
  when an entry carries it (the same wording their tooltips carry, which vanish
  on paper). Both are plain blocks, in
  all ten languages, and the banner now **prints**: only its "back to the standard
  page" link stays web-only, so a PDF or paper copy of the reader view keeps the
  notice and key. In the reader view a supervision record also omits the
  supervisee's "now: …" current position (where a person went next is about them,
  not the owner's supervision); every export and the standard page are unchanged.
  In the editor, typing a supervisee's name into an empty field for the first time
  shows a one-time, dismissable hint (no modal) that it is another person's data,
  pointing to the Design-tab name hiding and the privacy notice — skipped when
  that name hiding is already on.

- **"Reader view" for assessors on the public living page (owner opt-in).** A
  committee member opening a public SigmaCV page can now switch to a view that
  shows every trust and context signal the owner's data already carries, without
  the owner having to know which toggles to enable. A new **Design → "Offer a
  'Reader view' on the public page"** checkbox (off by default) adds a quiet
  **Reader view** link to the living page; it opens `?view=reader`, where a fixed,
  documented preset (`READER_MODE_KEYS`: provenance footer, institution-verified
  marks, research areas, collaboration breadth, the per-entry context — open-access
  badges, citation counts with context, author role, per-work indicators, CRediT
  roles, open data / code links, replication evidence, archival status, public
  evaluations — and the supervision summary line) is forced on, retracted works
  stay visible with their badge, and every
  entry carries a small provenance mark (record source, Crossref enrichment,
  verification, retraction, last-verified date) with the full explanation as its
  tooltip. The view never adds metrics the owner did not choose and opens with a
  banner stating that nothing in it is a score. The standard page is byte-identical
  either way; the param is ignored unless the owner opted in; the reader view is
  `noindex` with a canonical link to the plain page, and the social card, JSON-LD,
  machine formats and every export are unchanged. The Share panel shows the
  reader-view URL next to the public URL once enabled.
- **Structured supervision & mentoring records.** A Supervision entry can now
  carry structured fields instead of one free-text line: the supervisee, degree
  level (bachelor / master / PhD / postdoc / clinical fellow / other), your role
  (primary, co-supervisor, committee, mentor), years, status (ongoing / completed
  / discontinued), thesis title + DOI or URL, the person's current position, and
  the host institution. Structured entries render as the same two-line record
  Positions and Education use (name — degree, role; right-aligned dates; a muted
  line with the linked thesis, the institution and "now: …") in the HTML/PDF,
  DOCX, LaTeX and Markdown exports and on the public page; entries without the
  fields keep their free-text line. Records are yours (ORCID carries no
  supervision data) and survive every re-sync; a thesis DOI's title and year are
  gap-filled from Crossref, then DataCite, and the institution is linked to its
  ROR record, all fail-soft. The R4RI "development of individuals" narrative
  module now counts these records as evidence — without the supervisee's name.
- **Design → "Show a supervision summary line"** (off by default, like every other
  figure): "12 supervised: 5 PhD (4 completed), 6 Master's, 1 Postdoc" above the
  Supervision section, computed only from the entries actually listed.
- **Design → "Show a degree-level description instead of supervisees' names"**
  (off by default): a supervisee's name is third-party personal data you publish,
  so the editor reminds you to add one only with the person's agreement, the
  privacy notice says so in all ten languages, and this switch replaces each name
  with "PhD student" / "Master's student" / … on the public page, in every export
  and in the public JSON — while the editor keeps the name.
- **Research software is now its own CV section, split out of "Datasets &
  Software".** Software deposits (Zenodo/DataCite `Software`, OpenAIRE
  `software`, an ORCID work typed `software`, or an OpenAlex work whose DataCite
  `raw_type` is Software) land in a new **Software** section right after
  **Datasets** (the old section is retitled to plain "Datasets", in all ten
  locales — a heading you renamed yourself is left alone). Research-software
  assessment (FAIR4RS, RSE careers) treats code as its own output class, and
  funders that count it (SNSF SciCV, NWO, Wellcome, NIH biosketch, NSF Products)
  now show the section in their one-click CV models. Each Software entry keeps
  the same citation line and gains a muted details line — **Source code** link,
  **Version** and **License** (read from DataCite `version` / `rightsList`; hidden
  on the parser-safe ATS template) — with the Software Heritage **Archived** link
  still available via `display.showArchivalStatus`. The public JSON-LD emits a
  `SoftwareSourceCode` node per software item, the Atom feed, the public-page
  filters, the narrative "contributions to knowledge" evidence counts and the
  research-output ledger all count the new section. **No re-sync needed**: a saved
  CV is migrated on read — software items move from Datasets to Software keeping
  their curation (hidden / "not mine" / reviewed / order) and every per-view
  "hide from this view" choice and saved preset that referred to them — and a rebuild
  preserves that curation across the move too. DOI de-duplication (Zenodo
  concept↔version siblings vs the OpenAlex copy) works across both sections.

- **"Verified" mark on institution-confirmed positions, education and honours.**
  Entries that a trusted organisation asserted on your ORCID record via the
  Member API (rather than you typing them in) were already flagged in the editor,
  but the reader of your PDF or public page never saw it. A new opt-in
  **Design → "Mark positions & education confirmed by the institution via
  ORCID"** toggle (off by default, like every other evaluative signal) renders a
  small green **✓ Verified** mark on those entries in the HTML/PDF exports and the
  living public page, with an accessible title naming the confirming organisation
  when ORCID supplies it ("Verified by Nagoya University via ORCID…"). Hidden on
  the parser-safe ATS template like all badges. The confirming organisation's
  name is now captured at sync (`meta.verifiedBy`), so a re-sync is needed before
  existing CVs can name it; the mark itself works on already-synced data.
- **Provenance ledger.** The opt-in data-provenance footer (_Data-provenance
  footer_ in Design, still off by default) now ends with a short two-column
  table stating how verifiable the document is, line by line and each with its
  own denominator: entries matched by identifier vs. added by DOI vs. entered by
  hand vs. matched by name only; positions/education/distinctions asserted by a
  trusted organisation; entries resolvable by a persistent identifier (DOI /
  PMID / arXiv / ORCID); source-attributed publications the owner confirmed;
  retracted works still shown. It measures the **document**, never the
  researcher, and is deliberately not a score. The same lines appear in the
  editor's _Where this came from_ panel. On the public page the ledger is
  computed from the stored document before the public projection (which strips
  the attribution and review signals it counts), so it reads the same there as
  on the PDF.
- **Collaboration breadth (opt-in).** A new Design toggle, _Show collaboration
  breadth_ (off by default), adds one sentence to the research-summary block —
  "Co-authors from 14 countries · 62% of works international — most often Japan,
  France, … · based on OpenAlex affiliation data; n = 42" — from the per-work
  authorship countries stored at sync. Country names follow the CV's language.
  Descriptive only: no map, no chart, no ranking. HTML/PDF only, and it follows
  the summary block's placement like the output ledger.
- **Self-referencing share — owner only.** When at least 30% of the references
  in your papers point at your own work, over at least 10 works, the editor's
  _Needs your attention_ panel adds one information line saying so (not a
  warning, not counted as a to-do): some panels look at this figure, and nothing
  on your CV shows it. It is never rendered on any export, the public page, or
  the machine downloads — the per-work reference counts it is built from are now
  stripped from the public and preview projections too.
- **Opt-in per-publication indicators.** A new Design toggle, _Show
  per-publication indicators_ (off by default, like every evaluative toggle),
  renders a compact pill next to each publication that carries a value: the NIH
  iCite **RCR**, OpenAlex's **FWCI**, how many **clinical articles** cite the
  work, and whether iCite classes the work itself as clinical. Each pill carries
  its own caveat as a tooltip, appears only where the source reports a value
  (RCR and clinical citations need a PMID, so they are biomedical-only), and
  nothing is summed, averaged or ranked — per-work values are defensible where
  the aggregates deliberately withheld from the metrics catalog are not.
  HTML/PDF only: the DOCX, LaTeX and Markdown renderers have no per-entry badge
  hook, so they are unchanged. The iCite _Approximate Potential to Translate_
  is stored but never displayed — it is a model prediction, not an observation.
- **More assessment context stored per work, for later.** Each sync now keeps
  the iCite translational fields (`clinicalCitations`, `isClinical`, `apt`) and,
  from OpenAlex, the distinct authorship countries and the reference /
  self-reference counts (`countries`, `refCount`, `selfRefs`) on the item. No
  aggregate is computed or shown from any of these.
- **Second retraction signal.** OpenAlex's own `is_retracted` flag is now read
  at build and unioned with the Crossref retraction check, so a work either
  source records as retracted is flagged.
- **Open peer reviews with a DOI.** Referee reports that a publisher registered
  against your ORCID in Crossref (eLife, PeerJ, F1000, BMC, MDPI and others
  deposit them as `peer-review` records) now appear in the **Peer Review**
  section as individual, citable entries — venue, year, a link, and the DOI of
  the work reviewed — beside the existing per-journal counts from ORCID. They
  are identifier-matched (the publisher deposited your iD), so they are included
  automatically; hide, "not mine", ordering and year/venue corrections survive a
  re-sync like any other entry, and a review OpenAlex already lists among your
  works is never shown twice.
- **CRediT contribution roles.** Each publication can carry your roles from the
  14-role Contributor Roles Taxonomy (Conceptualization, Formal analysis,
  Writing – review & editing, …). Two sources, always labelled: roles read from
  the publisher's Crossref record for **your own** contributor entry (matched by
  ORCID, never by name — coverage is still small, as few publishers deposit
  them yet), and roles you tick yourself under **Edit details**, shown as
  "self-declared" and never overwritten by a later sync. Off by default; the
  new **Show my CRediT contribution roles** display option adds a small
  "Roles: …" line under each publication (HTML/PDF), with a tooltip saying which
  source the roles came from. Localised in all ten languages.
- **Verifiable narrative CV — cite your own entries inside the prose.** A narrative
  module (UKRI R4RI, SNSF, NWO, Royal Society) or a free statement can now reference
  any entry of the CV by writing its id as `[[id]]` — the "Insert evidence" button
  under the text box offers the entries that support that module (publications and
  datasets for _contributions to knowledge_, supervision and teaching for
  _individuals_, …) and inserts the reference at the caret. Every export renders the
  same reference from the same resolution: an inline link to the entry on the HTML
  page and the PDF, a linked "(Author Year)" label in DOCX (a bookmark on the entry),
  `\cvevidencecite{label}{bibkey}` in LaTeX (the key matches the .bib export, so a
  one-line `\renewcommand` turns them into real `\cite{}` calls), and
  `[label](#item-…)` in Markdown. The reference follows curation: hide an entry or
  mark it "not mine" and the reference stops resolving — it is dropped from every
  export (never shown raw), the editor shows how many references broke, and the
  "Needs your attention" panel lists both broken references and narrative modules
  written without a single linked entry. The AI first-draft (bring-your-own-key)
  now lists each output with its reference token and is asked to cite with it.
  LaTeX export also gained the prose sections themselves, which it previously left
  out.
- **Career context (opt-in, self-declared).** SNSF, Wellcome, UKRI R4RI and ARC
  ROPE ask applicants to state contextual factors so a panel can judge output
  relative to opportunity. The Profile panel now has a structured "Career context"
  list — career breaks, part-time periods (with a working-time %), clinical or
  caring duties, service, other — plus a first-publication year (detected from
  your kept publications; you can override it). Rendered as plain lines with the
  header in every format (HTML/PDF, DOCX, LaTeX, Markdown) and on the public page
  **only** when "Show career context on the CV" is on (default off). Shown as
  context, never used to normalise anything: no figure in SigmaCV reads these
  values (DORA / CoARA). Entries survive re-sync; they are stripped from the
  public projection unless shown, covered by the privacy notice, and included in
  the account data export (which exports the whole CV document).
- **Open data / code links under each publication.** Each publication now
  carries the datasets, accessions and code repositories it is based on,
  gathered from three identifier-matched sources during sync: Europe PMC's data
  links (text-mined and publisher-asserted accessions such as GEO, ENA, PDB,
  UniProt), Crossref's `is-supplemented-by` / `has-part` / `references`
  relations to a data-repository DOI or repository URL (Zenodo, Dryad, OSF,
  Dataverse, Software Heritage, GitHub…), and your own DataCite deposits that
  declare which paper they supplement — so a paper "knows" its dataset even when
  the paper's own metadata is silent. Never name-matched; figshare excluded as
  elsewhere; at most 20 links per work; a bounded number of works is checked
  per sync — never-checked works first, then the longest-unchecked ones — and
  finds are kept across re-syncs. Every checked work is stamped
  (`meta.dataLinksCheckedAt`) whether it found anything or not, so a work
  neither source has anything to say about rotates out of the queue instead of
  being re-queried on every sync and starving the rest of a large CV.

  A new **Show open data / code links** toggle (off by default) renders them as
  a compact muted line under the entry — "Data: GEO GSE12345 · Zenodo
  10.5281/… — Code: github.com/org/repo" — with real links. Independently of
  the toggle, the public page's structured data now describes each such work as
  `isBasedOn` its `Dataset` / `SoftwareSourceCode` nodes (schema.org), the
  machine-readable paper↔data link for Google Dataset Search and answer engines.
  Europe PMC's has-data flag is recorded per work (`hasDataStatement`) as plain
  open-science metadata, and a PubMed id it resolves is back-filled when
  OpenAlex had none.

- **Replication evidence (FORRT/FReD) — dormant, import-fed.** Same pattern as
  WHO ICTRP: a Postgres reference table (`ForrtReplication`), bulk-imported from a
  FORRT Replication Database (FReD, CC-BY) CSV export by `npm run forrt:import`
  (`scripts/forrt-import.ts`, tolerant column matching), read by
  `src/lib/forrt/client.ts`. Both DOIs are identifier data, so a match is
  **DOI-matched — auto-included, never a review candidate**: a replicated work
  gains `meta.replications`, a replication study gains `meta.replicationOf`,
  folded in during sync by `enrichCvWithForrtReplications`
  (`src/lib/canonical/enrich.ts`) and surfaced in the provenance summary as
  "FORRT". Opt-in render toggle `display.showReplications` (default **off**,
  like the other evidence toggles) shows a muted "Replicated: N studies (…)" /
  "Replication of: …" line with DOI links under the HTML/PDF/public-page entry;
  outcome wording uses FReD's own labels, localizing only the generic buckets
  (success/failure/mixed/informative failure). **DORMANT until the maintainer
  provisions a FReD export** — the table is empty by default, so this ships as a
  no-op; see the go-live checklist in `CLAUDE.md`. `meta.replications` /
  `meta.replicationOf` now survive re-sync (the build previously rebuilt `meta`
  from scratch and silently dropped both every sync), and a new
  `meta.replicationsCheckedAt` sentinel is stamped on a genuine miss too, so the
  bounded per-sync check rotates never-checked works to the front instead of
  re-querying the same first page of the CV forever while later works were never
  reached.
- **Frozen, citable CV versions ("freeze & cite this version").** A new
  **Versions** menu in the editor freezes the CV exactly as it is now (up to 20
  per CV; the owner deletes explicitly). A frozen version never changes, so an
  assessment committee can read a stable copy while the living page keeps
  re-syncing. Each version can be made public on its own unguessable link
  (`/p/<slug>/v/<token>`, served through the same renderer and machine formats as
  the live page, `noindex`, canonical → the live page) and carries a **"what
  changed since"** report — items added / removed / hidden / shown again per
  section, narrative word-count deltas, metric changes, and the names of changed
  display/profile settings (never their values) — as HTML or Markdown, for the
  owner from the editor and publicly when the version is public. Private notes,
  saved presets, personal fields and the internal review signals are never
  stored in a frozen copy; snapshots are included in the account data export and
  deleted with the account.

  **DOI minting is built but dormant** (open-science roadmap C5): the "Mint DOI"
  button is disabled until the operator sets `DATACITE_REPOSITORY_ID`,
  `DATACITE_PASSWORD` and `DATACITE_PREFIX`; without them the endpoint answers
  `409 doi-minting-disabled` and makes no network call. With them, a public
  version gets a findable DataCite DOI (creators = owner + ORCID, `IsNewVersionOf`
  the previous minted version), surfaced on the frozen page, in its JSON-LD
  `identifier` and as a Signposting `cite-as` link.

- **Three open-evidence enrichment sources: OpenCitations, Software Heritage,
  Sciety.** All bounded, fail-soft, opt-in display, off by default.
  - **OpenCitations** independent citation count (`src/lib/opencitations/client.ts`)
    alongside OpenAlex's own — when `display.showCitationCounts` is on and an
    OpenCitations count is available, the citation badge's tooltip breaks the two
    out ("OpenAlex 12 · OpenCitations 9") without changing the visible number, a
    second, independently-computed count is an honest multi-source signal rather
    than a "more accurate" replacement.
  - **Software Heritage** archival status (`src/lib/softwareheritage/client.ts`)
    for software items in Datasets & Software whose source-repository URL could be
    identified (from DataCite `relatedIdentifiers`, extended to carry one). New
    opt-in `display.showArchivalStatus` shows a small "Archived" link to the
    preserved snapshot; the SWHID is also added to the item's public JSON-LD
    `SoftwareSourceCode` node.
  - **Sciety** aggregated public evaluations of preprints
    (`src/lib/sciety/client.ts`, parsed from the DocMaps format). New opt-in
    `display.showPublicEvaluations` shows a muted "Publicly evaluated: eLife
    (2024) · PREreview (2024)" line, each name linking to the evaluation.
- **Confirm a flagged publication is yours.** Works the misattribution heuristic
  flags — or that carry a review flag (name-matched, ORCID-conflicting, duplicate,
  ORCID-DOI discovered) — now offer a quiet **Confirm** toggle in the editor, so
  "I checked this, it really is mine" is recorded rather than left implicit.
  Previously a work you had examined and kept was indistinguishable from one you
  had never opened, which meant no honest statement of the form "this profile is
  researcher-confirmed" was possible.

  Deliberately scoped: Confirm appears **only where there is a reason to doubt**,
  never on soundly-matched work. Asking a researcher to re-confirm every
  publication is busywork and contradicts the precision-first design of the
  misattribution heuristic, which flags a work only when it fails two independent
  checks. On a clean profile nothing changes.

  Asserting "Not mine" — individually or in bulk — records the review too, since
  adjudicating a work is reviewing it. The record survives re-sync, and is
  **stripped from published CVs**: when you reviewed each work is private curation
  behaviour, not something a public page or machine download should carry.

### Changed

- **Entries you had cited with the old button now become contribution cards too.** Before contributions were cards, "Cite one of my entries" dropped a marker at the top of the section. A paragraph made only of such markers is now turned into one card per entry, in order, when the CV opens, and an entry that already has a card is not added twice.
- **Contributions are cards you edit, move and delete, and they print as a proper list.** Each entry you add under a contributions section (the FRQ's second section, the Tri-agency's "Most significant contributions", R4RI's knowledge module) is now a card, not lines of text: its title and reference come live from your record, and you write the period, the audience (A, B, C), your role, the impact and where the work is cited, each line with its own link. Cards move up and down and are deleted with one click; a contribution that is not one of your entries takes a title of its own. A picked work starts with its year and the clinical guidelines that cite it, which you can edit or remove, and it is no longer offered in the picker. On the CV, in PDF, DOCX, LaTeX and Markdown alike, each contribution is a numbered block: the title, the period and audience spelled out, the role and impact under their labels, the places it is cited as links, and the reference set apart, your name in bold. Existing text is cleaned up when the CV opens: an entry you had picked becomes a card with what you wrote for it, a suggested entry you had written a role or impact for becomes a card too, and the ten suggestions nobody touched disappear.
- **The contributions section is built from the entries you pick, not guessed.** Under a contributions section (the FRQ's second section, the Tri-agency's "Most significant contributions", R4RI's knowledge module) the picker now reads "Add one of my entries as a contribution", and each entry you choose arrives at the end of the list as a numbered stub: the period, the audience slot, the role and impact slots, the clinical guidelines that cite it, and its reference, with the role slot selected so your first keystroke fills it. The starter draft no longer lists ten guessed candidates; it ends on "pick your publications in the Content panel" until the first pick. The picker offers your most cited works first there. Choosing an entry in any other prose section still inserts a citation at the cursor.
- **Placeholders in the preview lead back to the editor.** A bracketed placeholder line in a prose section ("[to complete]", a starter prompt) is highlighted in the editor's preview, signed in or on the anonymous preview page alike, and, when clicked, opens that section in the Content panel with its text box focused. Exports and public pages print the placeholder as plain text and carry no link.

- **A citation marker in a narrative section now reads as a citation.** Choosing an entry to cite used to drop `[[W2741809807]]` into the text, an opaque identifier the writer had to trust. The marker now carries the entry's short reference after a pipe, `[[W2741809807 | Chrétien et al. 2022]]`, so the text box reads like prose. Only the identifier counts: exports keep printing the entry's own reference, the label may be edited or deleted without effect, and every marker written before (bare identifier) is read exactly as before.

- **The Open access tab lists only the papers you can deposit today, and says why.** It listed every closed journal article — under a running embargo, with no policy known — with the publisher's record and the full statutory text under each. It now lists a paper only when a ground exists today: the publisher's recorded permission with its embargo over (the record's end date, or its duration counted from the paper's date), or a statutory secondary-publication right whose delay has run (France, Germany, Austria and Belgium after twelve months, the Netherlands after six, Bulgaria on acceptance) — a rule of law a publisher's terms do not remove. Each row is the title, the one action with Copy DOI, and one sentence naming the ground ("Allowed by the publisher's policy: accepted manuscript, as OA.Works recorded on 2021-01-27. The embargo ended on 2022-06-24." / "Allowed by law — Code de la recherche, art. L533-4 (France): the accepted manuscript, 12 months after publication (since 2024-12-31), under the conditions in the record below."); the record, the statutory text and the form notes stay behind the row's disclosure. The state chip, the two help paragraphs and the Search-indexing / Institution-listing status rows are gone from the tab (both choices stay in the Publish menu and their prompts). The chips on the publication rows follow the same list.
- **The German and Austrian secondary-publication lines are dated.** Germany's § 38 Abs. 4 UrhG has been in force since 1 January 2014 and Austria's § 37a since 1 October 2015; whether either reaches a contribution published earlier is disputed (Germany) or unaddressed (Austria), so — as for Bulgaria, Spain and Japan — the line is no longer shown under a work from an earlier year, and each line now says since when the right exists.
- **Japan's open-access policy is read from the Cabinet Office's own documents.** The worklist's Japan line pointed to a university library's English explanation. It now links the Cabinet Office's basic policy of 16 February 2024 — labelled "policy text", a kind beside "legal text" and "guidance" — and its implementation measures (21 February 2024, revised 8 October 2024), and its statements follow those texts: projects from calls newly opened from FY2025 (JSPS KAKENHI, JST Strategic Basic Research except ALCA-Next and CRONOS, AMED's advanced R&D support, JST FOREST); the publisher's version or the accepted manuscript, in the institution's repository or another platform findable through NII Research Data Cloud; "immediate" means no embargo, with no fixed period but about three months to being public as the guide; and where a journal's embargo prevents it, the reason is reported to the funder and the deposit made promptly once it lifts. The line now appears under journal articles only, as the policy covers papers in e-journals.
- **A prose section holds 20,000 characters, not 8,000.** The cap on a narrative section's body was sized before any funder format with a six-page limit and no word limit existed in the catalog: at roughly 3,000 to 3,500 characters a page, the FRQ contributions section alone can exceed 8,000, and the editor cut applicants off mid-sentence with no way round it. The cap is now 20,000 per section, the schema, the editor counter and the published JSON Schema all reading the one constant.

- **Sixty closed papers read as a list again.** Each closed work in the deposit worklist showed five to ten lines of policy text. It now shows two — the title with its journal and open-access label, then the one deposit action with Copy DOI — and one disclosure per work holds the publisher's record, the statutory rule, the form notes and the other places. Works the record names a version for come first, then those with no record, then "only if your agreement allows", then works with no deposit action. The panel is titled for what it is now that it has its own tab ("What you can act on"), the open-access label "Not determined" reads "Unknown", and the accessibility audit's findings are in: the title is the tab's second-level heading and the groups third-level, "DOI copied" is announced once in a single status region rather than by a live region on every button, every external link and every jump button is described by a hidden note, and the Copy DOI button meets the minimum target size.

- **The worklist no longer lists works by the affiliation printed on them.** "Works whose printed affiliation lacks your institution" listed, under bare ROR ids, every paper dated during a listed position that named another organisation — which is every paper that came out after a move, and every hospital ROR records as related to its university rather than part of it. Nothing in the editor can change what a paper printed, and nothing counts it: the institution page counts every listed work of a researcher who consented, and the reconciliation export matches by ORCID. A list with no action is gone, with the "no affiliation data" bucket and the note on works not checked. Positions without an institution record stay — that one has an action — and their help now says what resolves it: add the organisation to the position on ORCID, then sync again (the editor has no picker, and the old text said it did).

- **The deposit worklist has its own editor tab.** "Affiliations & open access" sat at the top of the Content tab, above the CV's sections; opened, a long CV put dozens of rows of policy text before any section. It is help with depositing papers, not curation of the CV, so the editor now has a fourth tab, **Open access**, holding it — opened at once, with a short line when there is nothing to list — and the Content tab holds the sections alone. The no-login preview keeps its three tabs: the worklist stays the owner's.

- **Per-work funder ids are now stored.** Each OpenAlex work's acknowledged
  funders (`awards[]`: funder id in canonical OpenAlex URL form, display name,
  award number) are kept on the citation item as `meta.funders` — deduped by
  funder + award number, sorted by (funder, award) and then capped at 20 per
  work so the kept set is the same on every sync, rebuilt from the source for
  every work OpenAlex returns (a work carried over from the previous document —
  manual, claimed by DOI, ORCID-only candidate — keeps what it had) — so a later
  funder join (matching a work's funder against the researcher's own ORCID /
  Crossref grants) needs no re-sync of every account. Not rendered in any
  output, and stripped from every public surface: the living page, its
  `.json` / JSON-LD / CSL-JSON / BibTeX downloads, OAI-PMH records, frozen
  versions and the anonymous ORCID preview. The owner's own JSON export and the
  account data export keep it (it is the owner's data). A malformed stored
  entry now degrades on its own instead of dropping the work's whole list; the
  OpenAlex funder id an ORCID grant borrows by award number is normalised to
  the same URL form. Published JSON Schema (`/schema/cv/v2.json`) regenerated.
- **The public per-publication tools row is collapsed to its actions.** Under
  each work the living page shows at most "Cite · Full text · PubMed" (and
  "Abstract" when abstracts are on); the BibTeX / RIS / CSL-JSON download links
  stay inside the "Cite" disclosure and are now hidden by an explicit,
  engine-independent rule until it is opened (no JS; the summary is
  keyboard-toggleable). The invisible COinS span for Zotero is unchanged.
- **Metric caveats moved to a second line.** In the HTML/PDF/public header each
  metric's label + value lead the row and its interpretation anchor + coverage
  note ("1.0 = NIH-funded average; biomedical (PMID) works only · mean over 39
  works with RCR") follow on a smaller, muted second line (`.cv-metric-note`) —
  still visible by default, never a tooltip. The plain formats (DOCX / Markdown
  / LaTeX) keep one line per metric with the note in parentheses.
- **Every displayed metric now carries a reader-facing caveat.** h-index,
  i10-index, works count and citation total used to render as bare numbers,
  while the "not field-normalised — DORA/CoARA discourage this" caution appeared
  only in the owner's metric picker. Each now shows a short, neutral context line
  next to its value in the HTML/PDF and public page (e.g. h-index: "not
  field-normalised; sensitive to career length and field"), in all ten languages,
  matching what the field-normalised measures already did.
- Routine dependency refresh: Next.js, Prisma, Zod, Vite/Vitest tooling and types
  moved to their current releases. Also Playwright (the npm package and the Docker
  runtime base image together, as one version — they are guarded to match, because
  a mismatch means the PDF renderer cannot launch Chromium), Motion, Vitest 5 and
  lint-staged.
- **Corrected two false claims in the public documentation.** The README, the
  contributor guides and the AI-facing `/llms-full.txt` all described SigmaCV as
  offering an optional **Sigma-Score** metric. No such metric exists — the name is
  a working title and the index it alludes to is a design concept, not something
  the tool computes. `/llms-full.txt` additionally listed **FWCI** among the
  field-normalized indicators SigmaCV prefers, when every FWCI-derived aggregate is
  deliberately withheld: its per-work baseline can only be recovered for works that
  already have citations, so the average silently drops uncited work and reads too
  high. Both files now state what is actually offered (the NIH iCite RCR) and why
  the FWCI aggregates are suppressed. This matters most for `/llms-full.txt`, which
  exists so AI assistants describe the tool accurately.
- **Published JSON Schema (`/schema/cv/v2.json`) gained the optional `reviewedAt`
  property** on CV items (an ISO-8601 instant; a malformed value degrades to
  "unreviewed" rather than failing the whole document). The schema was also
  regenerated: a number-or-string
  array is now expressed as `"type": ["number", "string"]` rather than an equivalent
  `anyOf`. No field changed its requiredness: Zod 4.5 would have started marking the
  advisory duplicate hint `meta.duplicateOf.tier` required, which the parser does not,
  so the canonical schema now states that fallback explicitly and a test guards the
  published schema against ever requiring a field the parser fills in itself.

### Fixed

- **The home page's structured data names the version that is running.** The description of the software that the home page carries for search engines (JSON-LD) still said version 0.2.0, published on 23 June 2026, through the whole life of 0.3.0: a release changes the version in several files, and that one was missed. It now says 0.4.0. A test reads each of those files and fails when one of them disagrees with `package.json`.
- **A build no longer depends on Google Fonts for the interface font.** The interface is set in Inter. Each build used to download it from Google Fonts before serving it from sigmacv.org, and Google answers one or two such requests in a hundred with font addresses Next.js cannot read ([vercel/next.js#99114](https://github.com/vercel/next.js/issues/99114), still open). The build then failed at random, in CI and on a deploy. The Inter files are now in the repository (version 4.001, SIL Open Font License 1.1, with the licence beside them), in the same seven script subsets as before, so a page still downloads only the scripts it shows: 48 KB for Latin, as before. Nothing visible changes, and a visitor's browser gets the font from sigmacv.org, as it already did.
- **The theme switch, the language menu and the "see it first" box work again on the About, FAQ, guide and landing pages, and visits to those pages are counted.** The pages built ahead of time (About, FAQ, Privacy, Terms, the guides, the glossary, the examples and the landing pages, in all ten languages: 460 pages) were sent a security policy that expects a per-request marker on every script. A page built once cannot carry that marker, so the browser refused its scripts, all but the small one that sets the light or dark theme. The pages displayed, but nothing on them responded: the sun and moon switch and the language menu did nothing, the name-or-iD box on a guide reloaded the page with what you had typed in the address bar instead of opening the preview, and the site's own visit counter never saw the page load. These pages are now sent a policy that lists the exact inline scripts they were built with and accepts script files from SigmaCV's own address. Inline scripts the page was not built with, scripts from other sites and `eval` are still refused. A new check opens a production build in a browser on every change, which the earlier tests did not do.
- **A name or iD typed into the "see it first" box never reaches the analytics collector, even when the page reloads with it in the address bar.** If the box is submitted before the page's script has loaded, the browser reloads the page as `…?who=<what you typed>`. The step that already strips a looked-up iD and a search query from what the visit counter is sent now strips that too, on every page, before the request leaves the browser.
- **An address with no page behind it gets a "Page not found" page in your language, and those visits are counted.** A mistyped or outdated address of more than one part (`/guides/a-guide-that-was-renamed`) was answered with the framework's bare "404 — This page could not be found", under the home page's title, and with every script of it refused: that page too was built once, so it could not carry the per-request marker the security policy asks for, and the site's visit counter never saw it. A broken link to the site went unnoticed. The 404 page is now made for each request, which is what lets it carry the marker. It says there is no page at this address, in the language the address is written under (`/fr/…`, `/ja/…`; English otherwise), and links back to the home page. The pages built ahead of time are still built ahead of time. Now that these visits are counted, an ORCID iD in the address of a visit, or in the address the visitor came from, is replaced by `_` in the browser before the count is sent, as the preview's address already was: with its hyphens, without them, or with the dashes a copy from a PDF leaves. A mistyped preview address (`/Preview/0000-…`) is counted as `/Preview/_`. Digits joined to the iD go with it, so that nothing of it can be read in what is left.
- **A dataset on Recherche Data Gouv, or any other Dataverse, is one line, not one per file.** Dataverse repositories (Recherche Data Gouv, Harvard Dataverse, DaRUS and others) register a DOI for every file of a dataset, and each file's record repeats the dataset's authors and their ORCID iDs. The Datasets section therefore listed the dataset and then every file in it, under its file name ("Experimental_results.tab"): for one researcher, 98 of the 117 records were files. A file is now recognised by its record (its landing page is the repository's file page, the dataset names it as one of its parts, or its DOI is the dataset's with a suffix), never by its title, and only the dataset is listed. The copies OpenAlex and OpenAIRE hold of the same files are dropped as well. The file records had also been taking most of the hundred records SigmaCV reads per researcher, so datasets that were pushed out by them now appear. Your CV is corrected at its next sync; a file line you had yourself chosen to show, or marked "not mine", is left as you set it. A dataset that is part of a larger one under a DOI of its own (a Zenodo record in a collection) is still listed.
- **The font requests behind the social cards now have a time limit.** The ten social cards (the picture a shared link to sigmacv.org shows) are drawn at build time, in fonts fetched from Google Fonts for the characters each card uses. A request that stalled, rather than failed, waited as long as Node.js allows (up to five minutes), well past the point where Next.js gives up on the card, after three attempts of 60 seconds, and stops the build. Each font now gets five seconds, after which the card is drawn without it, as when a request fails outright, and the build log says so. The five seconds are counted so that a build busy drawing other cards is not taken for a stalled connection. A font file answered with an error page is now a failure like the others; the page used to be passed on as if it were the font, and that did stop the build. The ellipsis that ends a shortened sub-heading is now in the font request too: without it, Next.js's image library fetched that one character from Google Fonts itself for seven of the ten cards, on every build, in requests no time limit covers. And a card whose fonts cannot be loaded is now drawn from what the build already has. Until now it was drawn in the image library's built-in font, and for what that font lacks (the Σ on every card, and all Chinese, Japanese and Korean text) the library went back to Google Fonts, so a stall still stopped the build, and an outage left empty boxes in place of the Σ and of that text until the next deploy. The Σ is now drawn as the site's own mark, and the Chinese, Japanese and Korean cards fall back to the English text. Nothing in that case contacts Google Fonts any more: the build passes, the cards are whole, and the build log names each card drawn this way.
- **Co-author names print the way the paper printed them.** Three kinds of glitch in the sources reached the citations: a capital after an accented letter ("ChréTien", what a title-caser leaves when it takes "é" for a word break), a character lost in an upstream decode ("Kenji U�da" for Kenji Uda), and an OpenAlex author profile named in another script than the paper ("Осаму Сузукі" for Osamu Suzuki, on an English paper). Names are now repaired before they reach any citation, in every format: the casing is fixed, a name garbled by a wrong character encoding ("ChrÃ©tien") is decoded back, and when OpenAlex's profile name is garbled or in another script, the name printed on the paper is used instead. Each repair leaves a sound name alone: all-caps names, real internal capitals ("McDonald", "Ó hUiginn") and Czech or German names whose letters merely look like an encoding fault ("LÍŠKA", "Strauß–Meyer") are kept as written. An author list the publisher deposited twice (the RECOVER study names five of its authors twice, in Crossref and in OpenAlex alike) is printed once. The bar for that is high, because dropping a real co-author is worse than naming one twice: at least three names repeated in the same order, never two people with different ORCID iDs, never on a byline of more than 500 authors. Stored CVs get the repaired names as they open, entries added by DOI or found through ORCID included; a doubled list or a name in the wrong script is corrected at the work's next sync. A frozen version of a CV keeps its citations exactly as they were frozen.
- **A HAL notice no longer asks for a version the publisher's policy does not allow there.** When HAL already holds a notice of a paper without a file, the Open access tab sends you to that notice. If the publisher's policy was the only ground for the deposit, and it names only places HAL is not (a preprint server, say), the row still said "Add the published version to the HAL notice …". It now says "Add your file to the HAL notice … only if your publishing agreement allows it", as every other place the policy does not cover does, and names no file to upload. When the law or the paper's own licence is the ground, the row names the version as before. In Spanish, every HAL-notice action now addresses you as "tú", like the rest of the tab.
- **"Cite one of my entries" had nothing to offer under the CV-FRQ layouts, and its panel was cut off.** A narrative layout hides the publication, dataset and supervision lists and keeps only the prose, and the picker only offered entries from sections on the page, so under CV-FRQ it showed "No matching entry" and a pasted reference would have been dropped at export. Your entries are now citable whether or not their list is on the page: a reference to an entry the document lists still links to it on the page; a reference to one it does not list prints the entry's short reference and links to its DOI or record page instead (HTML, PDF, DOCX and Markdown; LaTeX prints the label). The picker offers the whole record, the entries that fit the section first. The panel also opened inside a card that clips its overflow, so a long list was cut to its first line; the card lets it through now.

- **A public page under a funder layout describes itself the way it looks.** The CV-FRQ and Tri-agency layouts leave the headline and summary off the document (#496), but the living page's meta description, its social card and its JSON-LD `jobTitle`, and the ribbon of the marquee style, still read them from the owner's profile, so the page said one thing and its metadata another. Every surface that prints the headline or summary now reads one helper, `headerSummary`, which returns nothing when the layout hides them; the description falls back to the name and the latest affiliation, the card shows no headline, the JSON-LD carries no job title. The owner's text is untouched.

- **The evidence control under a narrative section says what it does for the writer.** It read "Insert evidence. Reference an entry with [[id]] — every export shows it as a link to that entry, so a claim can be checked", a description of the mechanism that a researcher found hard to follow. The button now says "Cite one of my entries", the search box names what it searches (publications, datasets, students), the line under it says what happens in plain words (the entry appears in the text as a marker between double brackets and becomes a clickable reference such as "(Chrétien et al. 2022)" in every export, so a reader can check the claim), the count reads "Cited in this section", and the warning about a citation to a hidden or removed entry says it will not appear in exports. Ten locales.
- **The CV-FRQ sections could be read on the CV but not found in the editor, and reappeared under other saved views.** A layout's narrative sections arrived collapsed in the Content column, and a collapsed prose card is only its title and a small chevron, so the pre-filled text (a starter draft since #494) showed on the page while the column seemed to offer nothing to edit; before the pre-fill an empty section had auto-expanded. Every visible prose section now opens the first time it appears. And a saved view, including the automatic "Before CV model" one, kept showing prose sections created after it was saved, because a section it had never seen kept its current visibility: such a prose section is now hidden by the view (a data section a later sync added still keeps its own visibility).

- **The data-links lookup cannot be held up by one failing work either.** The Europe PMC pass counts a work as checked only when every one of its lookups completed, and ordered its per-sync budget by that: a work whose data-links call failed on every sync stayed first in the queue and the rest of the CV was never reached — the stall just fixed in the publisher-policy pass. Every examined work is now stamped as tried, a failed or circuit-broken lookup included, and the rotation orders on that; a lookup that did not complete is still asked again, behind the works waiting for their first one.

- **The publisher-policy lookup no longer stalls on one slow DOI.** In the owner's sync, the OA.Works pass asks about each closed journal article in turn under a wall-clock budget, and a work whose call failed was left unstamped so it would be asked again first. A DOI whose record OA.Works computes slowly times out on every call, so two of them spent the whole budget on every sync and the rest of the CV was never asked about — on the live site, 64 of 3,285 closed articles had ever been checked. The pass now stamps every work it examines as tried (the policy and its date still come only from an answer), so a timing-out DOI queues behind the works waiting for their first lookup — and a work answered long ago that starts failing keeps moving back rather than holding the queue on its old answer date.

- **A clicked paper's DOI no longer reaches the analytics collector.** The site's Plausible script tracks outbound-link clicks, and its event carries the clicked URL — so a click on the owner worklist's ShareYourPaper link (`shareyourpaper.org/<DOI>`), or on any `doi.org` link, sent the paper's DOI to the collector. The init script's `transformRequest`, which already strips the looked-up iD from preview paths and the typed name from the lookup, now keeps only the origin of the URL an event carries before the request leaves the browser (`https://doi.org`): clicks still count by destination, and no identifier in a path — a DOI, an ORCID iD, an OpenAlex id — crosses the wire, whatever link a later change adds.
- **Two guide titles over Bing's 100-character `<title>` ceiling.** The French and German "responsible metrics" guides ran to 105 and 100 characters with the layout's " — SigmaCV" suffix (Bing's one "title too long" finding); now 90 and 99 with the suffix (the German one keeps "Leiden Manifesto" in full — a bare "Leiden" reads as the common noun), and a test now holds every guide title in every locale under the ceiling.

- **Homepage: the first thirty seconds.** The headline said the iD was the prerequisite ("from one ORCID iD") above a box that takes a name; it now leads with the outcome and the no-login path — "Your academic CV, built from the public record. Type your name to see it." The mission eyebrow ("Open infrastructure for responsible research assessment") is for funders and librarians, so it moves down to head the Why section; the hero's eyebrow now says what a visitor needs first: free, open source, no account needed to look. The sixty-word subtitle that listed five funders and four formats is two sentences (the funder names still live in the layouts section). The card loses three of its nine pieces: the box's hint is one line, and the two disclosures under the sign-in button — what we access, and what an ORCID iD is — become one, "How sign-in works". On phones the order is headline, box, subtitle, then the graphic, so the box is on the first screen instead of two screens down. Ten locales; the social-card image follows the new copy.
- **Lookup rows: the most recent record stands for the person, on two lines, without a rank.** OpenAlex keeps several author records for one iD, and the first-ranked one could be a decades-old institute — a searcher looking for themselves read "National Institutes of Health · 1975" beside their own name and concluded it was someone else. Among split records the row now keeps its place in OpenAlex's order but shows the affiliation with the most recent year (a record with no dated affiliation never displaces one that has one). Each row is a card: name on the first line, affiliation, years and the ORCID mark on the second, so they no longer run together; the list is unordered, because a numbered list puts a rank beside every name and the page promises none. The search box keeps what the visitor typed, with their casing, instead of echoing the lower-cased query the lookup ran.
- **Homepage: "see it first" is the front door, and it takes a name.** The sign-in card led with OAuth and kept the no-login preview as an afterthought under the buttons, and that preview took only an ORCID iD — the one thing a cold visitor is least likely to have to hand. The card now opens with one box (`SeeItFirstForm`, ten locales), headed "See what SigmaCV finds — before you sign in": an ORCID iD, bare or as an orcid.org URL, opens the automatic preview at `/preview/<iD>`; a name opens the lookup at `/search?q=` with the query carried over, under the same hygiene the lookup applies server-side (`src/lib/openalex/authorQuery.ts`, pure and client-safe, so the OpenAlex client never reaches the browser); an iD-shaped string with a bad checksum, or anything shorter than three characters, is refused in place with the reason, and focus returns to the field. The box never calls the machine build "your CV" — the preview's banner says it may hold a namesake's work, and a name lands on a list of people — so the button is a plain "Show me" and the hint says a name lists researchers who have an ORCID iD. The sign-in follows under a rule with one conditional line — "Is it yours? Sign in to curate, export and publish it." — and the quiet "Looking for someone else?" entry stays at the bottom of the card (both name paths reach the same `/search`; they differ in who is asking). The same box replaces the iD-only form on `/orcid-to-cv` and, headed as a retry, on the preview's malformed-iD notice. The lookup now shows one row per ORCID iD when OpenAlex holds several author records for one person (the first-ranked record's affiliation stands). Two cookieless events are added: `See it first` carries only whether an iD or a name was used, never the value; `Sign-in error` carries our own mapped bucket, never Auth.js's raw `?error`, so sign-in failures stop being invisible (Plausible had shown 21 visitors on that page in six months with no way to learn why). And because the box will send many more typed names through `/search?q=`, the Plausible pageview scrub now drops that query string before the request leaves the browser, as it already did for `/preview/<iD>`.
- **Institution pages and the comparison view: what the last full year stood at one reading earlier.** When the weekly refresh stores a new OpenAlex snapshot, the outgoing one moves into two new columns (`openalexPreviousAggregates`, `openalexPreviousFetchedAt`; additive migration; cleared with the snapshot when a ROR leaves the opted-in sets). The institution page's OpenAlex section, and each column of the comparison, then print one line — "At the previous reading (date), 2025 stood at 640 / 1,000 = 64%" — the honest stability signal the panel of 2026-09-10 asked for: both readings visible, never a difference, never an arrow, and nothing at all when either reading states no share for that year (a partial year at a year boundary, or below the floor), when the year is not among the years the compared columns share, or when the comparison's columns are skewed. The JSON export carries the earlier reading as counts only. Ten locales.
- **Comparison view: the counts-only JSON export (`/i/compare.json`, PR5 of the comparison programme).** The same organisations, years and counts the page shows — works with a status, open copies, none found, the status buckets, the field mix, each organisation's ROR and OpenAlex identifiers, folded entities, counted work types and snapshot date — and nothing the page would refuse to state: no share, no percent, no difference; each row says why the page states no share for it (`notStatedBecause`: partial year, below the floor, snapshots read too far apart) so a reuser can honour the same rules. Released under CC0 with a citation request carried in the envelope (OpenAlex, arXiv:2205.01833, and the method version `sigmacv-institution-comparison/v1`), readable cross-origin, never indexed, never cached, and behind the same rate limit as the page (now shared in `compareLimits.ts`); fewer than two organisations to set side by side is a 404 that names the ids left out and why (as the page does, with the page's three reasons stated separately), and a value that is not a ROR id is never echoed. The envelope also carries the page's own thresholds (the floor, the skew window) and a one-line meaning for each reason. The page links to it under the columns; the terms say the export is public data under CC0, which places no condition on its reuse, and that SigmaCV asks — without requiring it — that reusers cite OpenAlex and SigmaCV and do not republish it as a ranking (the owner's choice of 2026-09-10: a request, never a licence condition).
- **Comparison view: trajectories, status breakdown, field mix, and the way in (PR4 of the comparison programme).** Each column of `/i/compare` gains one small figure of its own — the organisation's stated open shares over the common full years on a fixed 0–100 axis, drawn in the text colour, a withheld year a gap and nothing drawn when no share is stated; never two lines on one plot, never a bar against another column's, and named for screen readers — then a second table splitting the open copies by OpenAlex status (gold, hybrid, diamond, green, bronze; `closed` stays the "none found" column above), and, for a row refreshed since #457, the field-mix table with its own total. The organisation's page gains its one way in: "Set beside another organisation" under the OpenAlex section, opening the picker with that organisation pre-ticked. Ten locales; the compare page's vocabulary ban covers the new copy.
- **Institution comparison view: two or three organisations' OpenAlex records side by side, never ranked (`/i/compare`, ten locales).** Designed by a five-lens panel on 2026-09-10 before any code, after the owner chose it on 2026-09-09. The page sets side by side the stored weekly snapshots of up to three organisations (`?ror=a&ror=b[&ror=c]`; the fourth and beyond are left out and said so), each in its own column with its own table — the full years every record covers, then that column's own incomplete year — each row `total (works with a status) | open copy | none found | open share`, the share in one cell with both of its counts under the floor and current-year rules of #456, and each column carrying its own as-of date, counted OpenAlex entity with the number of folded organisations, and country. Structure is the argument: columns are ALPHABETICAL whatever order the URL asked (a shared link cannot encode "X before Y"), the canonical URL is the sorted set of ids, the method box and the visible "not adjusted for field, language, publisher or size" label come BEFORE the numbers, there is no sort, no difference, no chart, no third column SigmaCV chose, no listed count, nothing from the consented figures, and when the snapshots were read more than 30 days apart every share is withheld ("records read too far apart") and the counts stand. Only an organisation under which at least one researcher chose to be listed (page existence — the count itself never reaches the page), whose snapshot parses and which has at least one full year over the floor can be set side by side; an id with nothing to show gets one neutral line, an id that is not ROR-shaped is never echoed. With fewer than two, a plain GET picker lists the organisations that can be set side by side (nothing pre-ticked beyond the URL). The page is `noindex, follow`, has no hreflang and is absent from the sitemap (a set of near-duplicate "X beside Y" pages is a crawl trap and the league-table artefact the project refuses). It checks its own bucket (20 per IP per minute) and then charges the public-page limit once per accepted organisation (at most three). Copy: a method box (what is counted, folding never parents, affiliations are publisher strings parsed by OpenAlex, "none found" ≠ none exists, the share's definition and floor, Method v1), nine caveats (field mix, size, current year, embargo lag, "none found" ≠ paywalled, folding, the self-selected universe, weekly drift, and — only when the columns are in different countries — national policy), and a disclaimer with the contact address; ja/zh say 並置 / 并列, never 比較 / 比较, and a test bans rank, verdict, comparative and compliance vocabulary in every locale. The index intro no longer says "never a comparison between institutions"; it says records can be set side by side, never ranked. The terms gain one sentence (a description, not an assessment; no republishing as a ranking, no automated decisions, no bulk extraction) and the privacy notice one (counts of works, never people; nothing about the listed researchers is used, shown or compared). Both invariant suites — the source grep and the offline render with `fetch` torn out — cover the new module, component and routes.
- **Institution pages: the field mix, so a share is read against what an organisation publishes.** The weekly OpenAlex snapshot gains one more grouped request per organisation (`group_by=primary_topic.domain.id`, verified live: four domains — Life, Social, Physical and Health Sciences — keyed by OpenAlex's domain ids; 12 polite-pool calls per row now — one entity lookup and 11 grouped requests), stored as counts with that request's own total under an OPTIONAL `domains` field of the counts-only snapshot (rows written before it still parse and simply show nothing until their next weekly refresh). The page renders it as one small table, "OpenAlex domains": works by the domain of their primary topic over the window, in OpenAlex's own domain order so two pages line up row for row (never sorted by count), with the total stated in the note (the rows can add up to fewer: a work OpenAlex has given no topic is in no row). The note says what the panel of 2026-09-10 asked it to say: the open share is not adjusted for this mix, and where two organisations differ here their shares do not measure the same thing. Counts only — never a field-normalised share, never a share of the mix; ten locales, under the same vocabulary ban as the share copy.
- **Institution pages: the open share, stated beside its counts.** The "Open-access status by year" table on `/i/<ror>` gains one column: the works OpenAlex records under any status but closed (bronze included), divided by that year's number of works with a status, stated as a whole percent in ONE cell with both counts (`400 / 1,230 = 33%`) — the one figure the institution pages derive from OpenAlex's counts (the owner's decision of 2026-09-09; designed by a five-lens panel on 2026-09-10 before any code). The share is computed at render from the stored counts (`src/lib/institutions/oaShare.ts`; the snapshot stays counts-only), and it is withheld, with the reason in the cell, for the snapshot's current year ("year not complete": the year is not over) and for any year below 100 works with a status ("too few works to state a share": at 100, one work is one printed point). The table's Total is now the sum of its own status columns — the same OpenAlex request, so the columns always add up and the share is bounded 0–100 % — rather than the works-by-year count from another request; the note says so, and the page names the years where the two differ by more than one percent. A note above the table states the definition, the floor, the current-year rule (and that the year before it may still move as embargoes end), and that the figure is not adjusted for field, language, publisher or size, so a few points' difference, or a shift between records read weeks apart, means nothing on its own. No sort, no difference between years, no colour, no axis; ten locales, with a test that the share copy carries no rank, verdict, comparative or compliance vocabulary in any of them.
- **Indexing as an active choice at publish.** Search indexing stays off by default, but it is no longer decided by silence: once a page is live and not yet indexable, one inline question — "Should search engines index your page?" — is put in front of the owner (ten locales), with what a yes does (search engines, and the OAI-PMH harvest an indexable page allows), one sentence that the institution listing is a separate choice asked next, and two equal buttons: "Yes" (one request that turns indexing on and touches nothing else) and "Not now" (sends nothing; remembered per page for as long as that page exists — the worklist keeps the choice reachable). It is an onboarding step ahead of the institution ask, never stacked with another prompt, and the worklist gains a "Search indexing" status row (not decided / off / on) with the same one-request control, so the open choice stays visible after a "Not now". Nothing is pre-ticked anywhere. A Playwright journey covers publish → question → not now remembered → yes.
- **Homepage: a quiet entry to the lookup.** At the bottom of the sign-in card, one line for the visitor who is not the owner — "Looking for someone else? Find a researcher by name" (ten locales) — linking `/search`. The hero and the sign-in call to action are unchanged.
- **Find a researcher by name (`/search`, ten locales).** The lookup's promise is on the page — "Look up what a researcher has published — not how they score" — and the page keeps it: a query goes to OpenAlex's own author search (`search=`, never the filter grammar, so a visitor's string can never become filter clauses under our polite-pool identity), restricted to researchers with an ORCID iD, ten rows in OpenAlex's order; a row is a name, the affiliation OpenAlex publishes with its years, and the ORCID mark — no works count, no citation count, no sort control — and leads (`nofollow`) to the automatic preview, which is where the third-party banner, the no-figure rule and the objection route already live. Only the bare page is indexable (and in the sitemap); a result page is `noindex`: a list assembled for one visitor's query is never a crawlable index of people. Cost control for a shared quota: its own rate buckets (20 per IP per minute; 300 per minute and 3,000 per hour globally — never the preview's), a bounded in-process cache of positive and negative answers, one attempt with a short timeout, and `no-store` for Next's data cache (a new `cache` option on `resilientFetch`), so an attacker-chosen query cannot write a disk entry. Queries are NFC-normalised, bounded to 3–80 characters and refused outright if they carry `, | ! : < > " \` or control characters. The privacy notice discloses the lookup beside the preview. A Playwright journey covers the round trip from name to preview.
- **A self-service objection route for people who never used SigmaCV.** The privacy notice promised that anyone could object to the no-login preview of their ORCID iD by email; now they can do it themselves at `/object` (ten locales): the page explains what objecting does and does not do, then one clearly labelled button sends them to ORCID once — through a second provider id on the same ORCID app, so the round trip is bound to that page and nothing else — and on the way back Auth.js's sign-in callback records the objection and **aborts the sign-in**: no account, no session, only `HMAC-SHA256(PREVIEW_SUPPRESSION_KEY, iD)` in a new `PreviewSuppression` table (additive migration; independent of `User`, so it survives an account's deletion and can pre-date the account). A suppressed iD is answered exactly like an unknown one — the empty notice, before any source is queried, cache dropped at once. Account holders get the same setting as a checkbox in the account menu ("Do not show an automatic preview of my record"), which also lets them switch it back on; a non-user who changes their mind signs in or emails. The landing page after the round trip carries the outcome only, never the iD, and is not indexed. The email route stays as the fallback, and the PR C env list still works for it. Go-live: register the second redirect URI (`/api/auth/callback/orcid-object`) on the ORCID app (CLAUDE.md checklist).
- **Institution listing: an active choice, put in front of you once — never a default.** The three institution consents stay off by default (a pre-ticked box is not consent), but they were easy to miss. Now, when your public page is live and indexable and a current position is linked to a ROR record, the editor shows an inline card once: "List yourself under {institution}?" with the disclosure (the OAI-PMH set for repositories; the institution page and its figures; nothing is listed until you choose; absence means nothing; withdrawal is immediate), two buttons of equal weight — "Yes, list me under {institution}" and "Not now" — and a "What this means" link to the privacy notice. "Yes" is one request carrying your full current publish state; with several current institutions a picker appears, nothing pre-ticked, and "Yes" stays disabled until you tick one — never two institutions in one click. "Not now" sends nothing and is remembered per set of ROR ids, so a new affiliation asks again; a later withdrawal in the Publish menu is remembered the same way. The owner worklist gains a first status line, "Institution listing" — "You are not yet listed under …" with the same "List me under …" button, "Listed under …" with a Change link, and the existing wording for a lapsed consent — which never counts as a gap in any figure. The Publish menu's three institution boxes now sit under a "Your institution" sub-heading that the Change link opens. The two consents are two SURFACES and are never collapsed into one: someone already on their institution's page but not in its repository set (or the reverse) is told exactly that, with a Change link, and is not asked again. The worklist's "List me under …" button now carries the same one-sentence disclosure and "What this means" link as the card, naming the institution whose repository set the listing would join. Withdrawing the last institution — from the toggle, the picker, or by removing the last kept id — is remembered as an answer, so the card does not come back. The anonymous preview never shows either; the privacy notice is unchanged; the copy is test-enforced across the ten locales (no compliance words, no mandate, no percentage or ratio, nothing that implies the institution asked).
- **Owner worklist: "Your grants and their open-access policies" — the funder join, owner-only, facts side by side.** A work's printed funders are often a co-author's, so the only funder statement SigmaCV makes is about the owner's OWN grants, and it makes it in the editor worklist alone. For each work that acknowledges one of the grants in the owner's Grants section, one row: the work, "acknowledges award X from Y" (or, when the work names the funder without an award number, the weaker "names your funder Y; no award number on the work"), the funder's recorded open-access policy with a link to the policy on the funder's own domain (otherwise "SigmaCV has no policy record for Y."), then "SigmaCV found: <one of the worklist's four open-access states>" and the existing Open Policy Finder link. Never a verdict, never a colour that says good or bad, never a count of works "needing action" (the heading carries no number), and the vocabulary is enforced across the ten locales (compliant, non-compliant, overdue, violation and now mandate).
  - **The join is conservative and pure.** A grant's funder id (ORCID's FUNDREF / ROR / GRID, a Crossref FundRef DOI, or a borrowed OpenAlex id) and a work's OpenAlex funder id live in different namespaces and are never compared as strings: a new `Funder` crosswalk table (additive migration; OpenAlex `/funders`: FundRef DOI, ROR id, Wikidata item per funder) resolves both to the same OpenAlex funder. An award number matches only after normalisation of case, whitespace, hyphens and slashes (leading zeros kept, three characters minimum) and never when a comparable id disagrees — the grant's own FundRef DOI or ROR id against the one OpenAlex records for the work's funder, or the OpenAlex id the grant carries or resolves to against the work's — so a grant whose funder is missing from the crosswalk is not thereby a grant whose funder agrees; only when neither side offers a comparable id does the award number decide alone; a GRID or RINGGOLD id counts as no id; a work whose award number did not match is never joined by its funder; hidden grants and hidden or "not mine" works never join; output order is deterministic. The crosswalk is written by the authenticated sync only, AFTER the owner's document is saved so the write never waits on it: at most 25 polite-pool calls per sync, each a single attempt with its own 10 s timeout and no retry, and no new lookup starts after 10 s; stalest first, refreshed every 90 days, fail-soft, ~0 calls once warm; the anonymous preview never writes it (tested).
  - **The funder open-access policy table (`src/lib/funders/oaPolicies.ts`) is committed, hand-written data keyed by FundRef DOI** — ten funders whose policy is public and stable (UKRI, Wellcome, NIH, NSF, ERC, European Commission / Horizon Europe, ANR, Gates Foundation, FWF, NWO), each with the policy URL on the funder's own domain, short factual statements, and an effective date only where the funder states one (a funder that scopes its policy by call carries the call wording instead of an invented January-1 date). Every entry is currently **pending live confirmation** — written from memory, with no verification date — and the owner sentence says so ("drafted from memory and not yet confirmed against the funder's site: …"); only an entry a maintainer has confirmed carries `lastVerified` and reads "as recorded on <date>" (the pairing is enforced by test). The pending entries are listed in `docs/FUNDER-OA-POLICIES.md` for the maintainer to check before deploy; the test fails if one is missing there, or if any field says compliant, non-compliant, overdue or mandate.
  - **Nothing of this is public.** `meta.funders` stays stripped from every public surface, and a source-level invariant test asserts that no public route, the OAI endpoint, the public JSON-LD / projection / formats, the renderers, the snapshot code, or the anonymous preview (route, workspace, builder) imports anything from `src/lib/funders/` or the crosswalk writer.
- **Institution pages: a per-researcher reconciliation export (`/i/<ror>/reconciliation.csv` and `.json`), behind a SECOND opt-in and a researcher-designated frozen version.** An institution reconciling its records (CRIS, repository, funder reports) needs, per researcher who chooses to help, a stable machine-readable list of "these are my works, this is the open-access state SigmaCV found, this is my affiliation" — endorsed by the researcher, versioned, and free of any verdict. This is the programme's ONLY per-person surface, and it exists because the researcher opts in a second time, designates the exact frozen version, and can withdraw at any moment. (1) **The second opt-in** — a new `Cv.shareReconciliationRows` column (additive migration) offered in the Publish panel only while "Show me on my institution's public page" is stored (not merely armed), posted on its own, and cleared in the same write whenever that consent is withdrawn — explicitly, with indexing, or on unpublish; the publish route accepts `shareReconciliationRows?: boolean`. Its copy, in ten locales, says what is shared (your ORCID iD; the works your public page lists with their DOI, year, type, licence and the open-access state found; the institutions you ticked), where (a public CSV/JSON under `/i/<ROR id>/reconciliation`), from which version (the frozen version you designate — nothing is shared until you designate one, nothing changes until you designate another) and how to stop (untick; the rows disappear with the next request); the privacy notice gains the matching sentence, and the GDPR export carries both new columns. (2) **The designated frozen version** — a new `CvSnapshot.forReconciliation` column, set from the Versions panel ("Use this frozen version for my institution's reconciliation export", with a tag on the designated row): only a public version can be designated (a private one's action is disabled with the reason, and the server answers 409 `not-public`), at most one per CV (designating another clears the previous in one transaction), making it private drops the designation, and deleting it drops it with the row. Designating computes the export's rows from the frozen document ONCE, right there, and stores them beside the flag in a new `CvSnapshot.reconciliationRows` column (additive migration; undesignating clears them; the same migration adds a partial unique index on `(cvId) WHERE forReconciliation`, so "at most one designated version per CV" is a database fact even under two concurrent designations), and either change — as does deleting the designated version — purges the institution pages this CV is consented to, so the page's line moves at once rather than within the cache TTL. (3) **The rows** — a pure module (`reconciliationRows.ts`) reads the frozen document through `freezeCanonical` and the public projection — never the live document, and only at designation — and emits EXACTLY fourteen columns: `orcid, ror_ids` (the consented ids still current, semicolon-separated — a lapsed id never rides a row), `item_id, doi, title, year, section_type, oa_state` (the owner worklist's four states: `open-cc | open-other | no-open-copy-found | not-determined`), `license, oa_url, retracted, snapshot_version, content_hash, frozen_at`. The work set is the public page's own list, now exposed as ONE shared predicate (`listedWorks` in `cvAggregates.ts`) that the per-CV aggregate uses too: a work absent from the page is absent from the export; a retracted work the page still shows is carried with its flag (the counts and the OAI-PMH records leave it out). No column carries a verdict, a percentage, a funder, a citation count, or anything from `meta` beyond the listed fields — a test greps the header and every cell of the CSV and the JSON for `compliant`, `non-compliant`, `overdue`, `%`, `share` and `rate`. A CSV cell a spreadsheet would evaluate (one starting with `=`, `+`, `-`, `@`, a tab or a carriage return — OWASP CSV injection) is prefixed with a single quote; the JSON row is untouched. (4) **The reader** (`reconciliationSources` in `listed.ts`) filters on seven columns in SQL — the page consent, the second opt-in, published + indexable, the id among the consented ids AND among the visible current positions (the lapse rule), an owner with an ORCID iD, and a designated public version WITH stored rows — selects those stored rows and the owner's ORCID iD from the User relation (the page itself still never reads it), never selects the live `document` nor the frozen one (no public request parses a document: a stored value is validated on read, and one that no longer parses is skipped and not counted as a contributor), and is bounded (first 1,000 CVs by id; the envelope says `truncated`). The page's count uses the same clause, so its line and the export's `contributorCount` agree. (5) **The routes** validate the ROR id by shape, share the public pages' rate limit, 404 a ROR nobody is listed under (the page's known-miss rule; a page with nobody sharing rows gets an EMPTY export instead), take no parameter beyond the id (the plan's "Institution input" veto — a query string changes nothing), and answer `Content-Disposition: attachment; filename="sigmacv-reconciliation-<ror>.csv|json"`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`. The CSV is RFC 4180 (header first, every field quoted, inner quotes doubled, CRLF records, an embedded newline stays inside its field, no BOM); the JSON is `{ ror, generatedAt, rowCount, contributorCount, truncated, rows }` — no aggregate, no ratio, no comparison with OpenAlex, no "unclaimed" row. Both invariant suites (source-level: no external client, no `fetch`; runtime: rendered with `fetch` stubbed to throw and `@/lib/http` torn out) now cover the new modules and both route handlers. (6) **The page** gains one line under "Machine access", shown from the first contributor (each row is a named, opted-in researcher, so there is no k here): "N researchers share their reconciliation rows: download CSV · JSON", and the "About this page" block then says that rows in the export identify the researcher by ORCID iD because each one chose to share them; the page itself stays roster-free. Ten locales throughout, with a per-locale vocabulary test (compliance, overdue, percentage, share as a noun, rate, ratio, mandate, and their zh/ja/ko/ru/de/fr/es/it/pt equivalents) over every new string. Deleting the account removes the researcher from the export at once (the snapshot cascade; tested against the delete route).
- **Institution pages: "Figures from researchers who chose to be counted here" — the researchers' own listed works, summed under k-anonymity (k = 5 per cell, complement suppression).** Each `/i/<ror>` page gains a second, separate count beside the existing "N researchers list this affiliation" (the repository-listing opt-in): how many researchers gave the PINNED institution-page consent for that ROR and whose consent is still active (a consented id no longer among the visible current positions is lapsed and not counted), each stated as its own sentence, never as a ratio of one to the other. Their figures are computed per CV at every write — sync, save and publish-state change, beside the OAI set key — into a new `Cv.institutionAggregates` column (additive migration; rows written before this change carry null until their next save or the weekly re-sync, and the page says how many are "not yet computed"; no backfill job) as COUNTS of exactly the works the public page and the OAI-PMH per-work records list (same projection, same selection, retracted works out; hidden, "not mine" and view-excluded works never enter), by year × the owner worklist's four open-access states (open with a Creative Commons licence / open with another or unknown licence / no open copy found / not determined — labels reused, not redefined) and by section; a work with no year is filed under "No year". The page sums them and shows a works-by-year table (rows = years, the year's total as the stated denominator, then the four states) and a works-by-section table, under four suppression rules in order, whose unit is the SET of CVs a figure comes from: a year row needs 5 contributing CVs; a cell nobody has a work in is a plain 0 (it discloses nobody), a cell 1–4 CVs contribute to reads "fewer than 5 researchers", and one 5 or more contribute to is shown; within a row whose total is shown, while the hidden cells together stand on fewer than 5 CVs the smallest shown cell is hidden with them, so the total minus the shown cells is only ever the sum of a hidden set that 5 CVs stand behind — never one or two CVs' figure, not even as the sum of two hidden cells; and across the two tables — both of which add up to the same overall total, so the shown sections minus the shown years always equals the hidden years minus the hidden sections, whether one table is fully shown or both are partially hidden — whenever the hidden year rows and hidden sections together stand on fewer than 5 CVs, the smallest shown entry of either table (year rows by their total, sections by their count; a tie goes to the year table) is hidden too, until the hidden set stands on 5 CVs, so a single CV's hidden year can never be read as the sections' total minus the shown years (or the reverse), nor one CV's hidden year minus another's hidden section as the difference between the two tables. A property test over 600 random pages asserts all four: every shown number has 5 contributors or is a structural 0, and every recoverable difference is the sum of a hidden set 5 CVs stand behind. Below 5 contributors the section is one sentence: "Fewer than 5 researchers have chosen to be counted here, so no figures are shown yet."; from 5 contributors with every figure suppressed, one sentence says so instead of two empty tables. No chart, no percentage, no share, no name, no per-person column and no link to any CV from the section; the Organization JSON-LD is unchanged (no `employee`/`member`, no numbers). The OpenAlex snapshot section and this one never meet: neither module imports or names the other, the page hands each only its own data, and a sentence states that the researchers' figures are not compared with OpenAlex's record and neither is subtracted from the other (tested at the source level). The reader is bounded (first 2,000 consented CVs by id, stated on the page when more exist) and reads Postgres only — five columns in SQL, the stored aggregate the only thing selected: the "consent still current" rule is a new `Cv.visibleCurrentRorIds` column (the bare ROR ids of all visible current positions, rewritten from the document on every write beside the OAI key; rows written before it carry `[]` until their next write, and are not counted until then), so no candidate document is ever parsed on a public request — both the source-level and the offline-render invariant suites cover the new module, reader and component. The column is derived from the owner's own data, so the GDPR export carries it; account deletion already drops the row. Copy in ten locales, with a test that none of it, in any locale, says compliant, non-compliant, overdue, share, ratio, rate or percentage.
- **Institution pages: "OpenAlex's record of this organisation", counts only, from a weekly snapshot.** Each `/i/<ror>` page gains a section rendered from a snapshot the internal resync tick stores on the `Institution` row (`openalexId`, `openalexAggregates`, `openalexFetchedAt`, `openalexLastError`, `openalexNextRefreshAt`) — never fetched when the page is opened: a request still reads Postgres only, and both the source-level and the offline-render invariant tests now cover the new module and component. The job refreshes at most 20 institutions per tick (~10 polite-pool calls each, paced, 60 s wall-clock budget, its own 5-minute guard), stalest first, only for ROR ids at least one researcher opted to be listed under; a failure is recorded on the row and retried a day later; a ROR that leaves the opted-in set keeps its trusted name but loses its OpenAlex columns. What the section shows: the counted entity ("counted as OpenAlex entity I…, lineage n, m associated organisations" — hospitals and labs that OpenAlex records as related or child institutions are folded in, since a CHU is a separate entity from its university, parents are not), a works-by-year table and an open-access-status-by-year table over the last six full years plus the current one (rows = years, columns = OpenAlex's own statuses, the year's total as the stated denominator), the top-15 co-author countries and top-15 co-affiliated organisations (the institution's own lineage and associated organisations excluded), and "as of <date>". Every series counts articles, reviews, book chapters and preprints only and says so — datasets swamp the current year (Nagoya shows 91,924 "works" for 2026). No ratio, no percentage, no share axis anywhere in the stored JSON or on the page (tested; on the page, superseded by the open share — see above), and a sentence states that these are OpenAlex's figures about the organisation, not about the listed researchers, and that the two are not compared. The trusted ROR name stays the page's name; OpenAlex's `display_name` appears only as counted-entity context. The Organization JSON-LD gains `sameAs: https://openalex.org/I…` when known. Copy in ten locales; "OpenAlex figures not fetched yet." until the first pass.
- **Wellcome's open-access policy is confirmed on its own site.** The funder policy table was drafted from memory, and its Wellcome entry pointed at an address that now answers 404 and paraphrased the 2021 policy. Read on wellcome.org on 2026-09-15 (the page says it was last updated on 2 January 2025), the entry now carries the current page, the date it was read and the policy as the page states it — Europe PMC on publication, CC BY (CC BY-ND by exception), the Version of Record or the accepted manuscript, a data availability statement — so the worklist's funding section says "as recorded on" for it. The same reading confirms Wellcome's deposit route: Europe PMC plus, for a self-archived accepted manuscript, is now the one action offered under a closed article that names Wellcome.
- **The funder open-access policy table is checked against the funders' own sites.** Every entry had been drafted from memory, and the worklist's funding section said so for each funder. On 2026-09-15 eight more were read on the funder's own pages and now say "as recorded on": UKRI, NSF, the ERC, the European Commission (whose terms are on its research executive agency's page), ANR, the Gates Foundation, FWF and NWO. Four addresses moved to the page that actually states the terms, and what the pages do not say was dropped or corrected — NSF states no version or embargo, the Commission's page does not say "immediate", ANR's terms apply to projects funded from 2022 and FWF's to projects approved after 31 December 2020 (not "calls"), NSF's deposit rule applies to awards from proposals submitted or due on or after 25 January 2016, and Gates asks for funded manuscripts immediately under CC BY 4.0, a preprint as soon as feasible, deposit in PubMed Central or another open repository and open underlying data, and pays no article processing charges. NIH's sites put a bot check in front of automated readers, so its entry stays marked as not yet confirmed.

- **The no-login preview shows no figure about the person, and says who it is for.** A visitor could open `/preview/<ORCID>` for any researcher and switch on that person's h-index, citation counts, per-work FWCI/RCR pills and a most-cited sort — a number on someone who never signed in and never chose it. The preview projection now strips the author-level metrics, the per-year series and every per-work indicator (citation counts, FWCI, top-decile, RCR, clinical citations, APT, the OpenCitations count), forces the corresponding display toggles off and resets a citation sort, and the anonymous render endpoint (`/api/preview/render`) re-applies that projection to whatever document the client posts, so no render can show a figure whatever is toggled — or forged in a request; the anonymous editor hides the metrics group and those toggles too (`anonymous` now reaches `StyleControls`). The privacy notice states the promise in ten locales. The page is framed for a third party: a banner says this is an automatic, unreviewed build that may include a namesake's work ("Look up what a researcher has published — not how they score") with a link to the objection route — or, when the researcher published an indexable page, points at that page instead (the sitemap's own predicate, resolved per request, never inside the cached build; a published-but-unindexed page is never revealed). Two calls to action, split: "This is my record — sign in" and "Know this researcher? Copy the link" (clipboard only, no email). Owner-voice copy on the preview ("Preview my CV", "Building your CV preview") is reworded for a visitor who may not be the owner, ten locales. Cookieless `Preview` / `Preview CTA` events carry the outcome or action only, never the iD. Two defects from the 2026-09-08 demand-side panel are fixed on the way: the provenance ledger no longer prints a percentage on recipient-facing pages ("4 of 10", not "4 of 10 (40%)" — the pure ledger keeps `share` for the owner's editor panel), and reader mode no longer forces the per-work FWCI/RCR indicators on (they exist for some fields and not others, so forcing them graded CVs by discipline). A Playwright journey covers the banner, the split CTAs, the absence of every figure control, and the published-page link appearing only once the page is indexable.
- **Privacy notice: the no-login ORCID preview is now described accurately, and people who never used SigmaCV get a stated objection route.** The notice said the preview was built "only from the public sources listed above" while naming five; the build queries seventeen, and the national funder, clinical-trial and patent registries (UKRI, NIH RePORTER, NSF, ClinicalTrials.gov, EU CTIS, WHO ICTRP, the European Patent Office) are queried by the researcher's NAME and organisation, for a person who may never have asked. The "What we process" list now names every source, says which ones are name-matched and that their results are shown only as flagged candidates; the preview paragraph states the Art. 14(5)(b) reliance (this notice is the information owed to someone who never signed up), the legitimate-interest basis, the APPI purpose of use, that the preview is discarded after a short cache and not stored as a profile, and that the analytics do not record which iD was looked up. A new paragraph under "Your rights" tells a non-user how to object (GDPR Art. 21): email with the ORCID iD, honoured within 30 days, no reason asked, nothing shown to visitors. That promise now has a mechanism: `PREVIEW_SUPPRESSED_ORCID_HMACS` (HMACs printed by `npm run preview:suppress-hash`, never plaintext iDs) makes a listed iD preview exactly like one with no public record — checked before the cache and before any source is queried. The Terms gain a "Looking up other researchers" clause (a preview is automatic, unreviewed by its subject, not an assessment or ranking by SigmaCV; no automated decisions, profiling, harassment or bulk extraction). And the analytics claim is made true: the Plausible init stub now scrubs `/preview/<ORCID>` to `/preview/_` before the pageview leaves the browser (tested in a sandbox), and `docs/ANALYTICS.md` carries the one-off ClickHouse deletion for rows recorded before this change. Ten locales throughout.
- **Showing a review candidate now counts as confirming it.** Works that arrive hidden with a review flag (ORCID-listed works OpenAlex did not attribute, name+organisation registry matches) were only ever confirmable through the row's Confirm button, which nothing pointed to; an owner who switched such a work on was still counted as "not confirmed" by the ledger and the review coverage. Switching a candidate on is now the adjudication: it stamps the review (single and bulk show), the row button shows "Confirmed", and documents curated before this change derive the same state, so no re-click is needed.
- **Provenance ledger: the "confirmed by the owner" line no longer counts every publication.** It read "0 of 107" on a CV whose 107 works were identifier-matched and never flagged — a false reproach, since the editor deliberately never asks a researcher to re-confirm sound work. The line now counts the works that needed a look (review flag or misattribution verdict) plus any the owner confirmed anyway, is labelled accordingly in ten locales, and is omitted when nothing was flagged.
- **Versions panel:** the hint under "Freeze as: Reader view" reused the living-page opt-in's wording ("adds a small Reader view link to your living page"), which is not what a freeze does; it now has its own inventory sentence.

- **"Verified" marks are granted only to entries a member ORGANISATION asserted
  on the ORCID record.** The ORCID reader treated any `source` other than the
  record holder's own iD as an organisation, so an affiliation added by a trusted
  individual (a delegate or assistant) was marked verified — with that person's
  name as the verifier — and one the owner typed through a member's
  search-and-link wizard was credited to the member. Verification now requires
  a member client (`source-client-id`) and no person as the assertion origin
  (`assertion-origin-orcid`); a vendor client writing on an organisation's
  behalf is credited to that organisation (`assertion-origin-name`). Entries
  previously mis-marked lose the mark on the next re-sync.
- **Minted snapshot DOIs now have honest erasure semantics (the DataCite mint
  stays OFF).** A DOI minted for a frozen CV version carries the owner's name
  and ORCID iD in a DataCite record that outlives the row it describes, so the
  code around it had to match GDPR Art. 17 and 13 _before_ the feature can
  ever be switched on. (1) **Deleting a minted version is refused** (`DELETE
/api/cv/snapshots/[id]` → 409 `doi-minted`, mirroring the PATCH guard): the
  DOI must keep resolving while the account exists. (2) **Account deletion
  withdraws every minted DOI first** (`withdrawMintedSnapshotDois`, called
  before the `User → Cv → CvSnapshot` cascade): each record is moved from
  _findable_ to _registered_ (`event: "hide"`) and repointed at a new static
  **`/withdrawn`** tombstone page (ten locales, `noindex`, outside `/p/`) that
  says the version was withdrawn by its owner — so the DOI resolves to an
  explanation, never to a 404 and never back to the erased data. Fail-soft:
  a DataCite outage is logged and deletion proceeds regardless; a no-op while
  the mint is disabled. (3) **Per-mint consent:** the mint endpoint now
  requires an explicit `{ consent: true }` body (422 `consent-required`
  otherwise), and the Versions panel shows a consent sentence + checkbox —
  naming DataCite as an independent controller and describing the hidden
  "registered" state that survives deletion — that must be ticked before each
  "Mint DOI". (4) **Privacy notice** (ten locales): the "exported and deleted
  with the rest of your data" sentence now carves out minted DOI records as
  withdrawn rather than deleted, and the recipients section names DataCite as
  an independent controller of the DOI record and describes the withdrawal
  state. (5) **Richer, all-public DOI metadata:** the payload now carries the
  creator's ROR-identified current affiliation, `References` relations to the
  shown works' DOIs (capped at 200; a CV _cites_ its outputs, it is not
  composed of them, so not `HasPart`), and `fundingReferences` from grants
  with a funder name and a funder or award identifier — reusing the public
  JSON-LD's own position / ROR / funding logic, on the public projection of
  the frozen document. (6) **A failed withdrawal is never lost:** a DOI that
  DataCite did not confirm hidden at deletion time is parked in a new
  standalone `DoiWithdrawal` table (DOI + retry counter + last reason; no user
  FK, no personal data — the cascade removes the only other copy) and retried
  by the internal resync cron until DataCite accepts it; a shortfall is logged
  at error level. (7) **The tombstone minimises the record:** the same PUT that
  hides and repoints the DOI clears its `References` and `fundingReferences`,
  replaces the title with "Withdrawn CV version" and reduces the creator to a
  bare name (no ORCID, no affiliation) — a cron retry, which has no name left,
  uses a placeholder. (8) **`References` follow the page's own selection**
  (`hideRetracted`, `peerReviewedOnly`, `countLetters`, `publicationsLimit`,
  per-view exclusions) — the DOI record cannot cite a work the frozen page does
  not show — and a retracted work is never cited even where the page lists it
  with its badge. (9) The consent sentence and both privacy-notice sentences
  now name what the record actually holds (name, ORCID iD, affiliation, the
  DOIs of the works shown, the funder / award identifiers of the grants shown)
  rather than "name, ORCID iD and link". (10) The Versions panel disables
  **Delete** on a minted row with a hint, and a 409 from the server is
  explained the same way instead of as a generic failure. (11) The withdrawn
  page says only that the version was withdrawn by its owner — no longer why.
  Nothing changes at deploy: `DATACITE_*` stays unset and
  `doiMintingEnabled()` stays false without credentials.

- **Reader view:** the per-entry provenance mark ("OpenAlex", "Crossref"…) no longer slides left over the indicator pills — it inherited the bibliography's hanging indent. A zero FWCI is also no longer shown on works from the current or previous year, where it is citation lag rather than a result.
- **The Sidebar template's public page collapsed to one narrow column.** The
  living page injected its view-filter bar (and the reader-view link/banner)
  between the template's `<aside>` and `<main>`; the Sidebar layout is a
  two-column grid expecting exactly those two children, so the bar took the main
  cell and the whole CV wrapped into the 265 px rail column underneath the
  sidebar. The chrome is now injected inside `<main>`, ahead of the first
  section, on every template and public style.
- **The owner no longer vanishes behind "et al." in their own citations.**
  Styles that cut long author lists (Chicago prints three of seven-plus authors,
  AMA likewise, Nature one of six-plus) dropped a middle-author owner from their
  own entry, leaving nothing for the identifier-driven self-name highlight to
  mark (24 of 48 entries on one real page). When the rendered entry prints none
  of the owner's known name forms, every format now appends a compact,
  localized tail inside the entry — "[incl. L. Peyro-Saint-Paul, author 9 of
  12]" — built from the identifier-derived author position and the owner's
  publication name (muted `.cv-self-tail` in HTML/PDF, plain text in DOCX /
  Markdown / LaTeX, highlighted like the self name). Never shown when the owner
  is printed, never for works without an identifier-derived position.
- **A dead upstream can no longer stall a CV sync.** Europe PMC's per-work
  `datalinks` endpoint hung (HTTP 500 / timeouts) on 2026-09-07 and, because
  each call was retried with backoff, the data-links pass alone took ~226 s and
  a re-sync ~250 s, with a warning logged per work. Both Europe PMC calls now
  make a single attempt with a short timeout (8 s search / 6 s data links, no
  retry); the data-links pass opens a per-sync circuit breaker after 3
  consecutive endpoint failures (the cheap search and Crossref lookups keep
  running, and the outage is logged once, not once per work); and every
  per-work enrichment pass (data links, OpenCitations, Software Heritage,
  Sciety, iCite, retractions) stops launching lookups after a 30 s budget.
  Works whose lookup was skipped, failed or deferred are left unstamped, so the
  normal rotation retries them on the next sync — nothing found is ever dropped.
- **Deploy:** the app container now runs a minimal init (tini) as PID 1, so the Chromium children Playwright spawns for PDF export are reaped instead of accumulating as zombie processes between deploys.
- **Your year / journal corrections on a publication now survive a re-sync.**
  The per-entry year and venue overrides you type in the editor (which every
  export applies to the citation) were dropped for OpenAlex works on the next
  sync, because the works builder rebuilt each entry's metadata from the source
  record without carrying them; the open-peer-review builder already did. Both
  are now kept exactly like the other owner edits (role / institution / dates on
  positions, the display-text override), with the source values refreshing
  underneath so "revert to source" still works.
- **Bounded enrichment results no longer vanish for the tail of a large CV, and
  the passes now rotate instead of re-checking the same head forever.** The
  post-sync lookups that run against a per-sync cap — iCite RCR + translational
  indicators, the Crossref/Retraction Watch retraction check, OpenCitations
  counts, Software Heritage archival status, Sciety public evaluations — wrote
  their results onto each work, but the next sync rebuilt every work from
  scratch, so works past the cap lost them on every rebuild and the cap was
  spent on the same first entries each time. The builders now carry every such
  result across re-sync (a carried Crossref retraction flag is unioned with
  OpenAlex's own signal, never cleared), each pass stamps a `…CheckedAt`
  sentinel on every entry it examines (hit or miss), and each queues
  never-checked entries first, then oldest-checked — the same scheme the data-
  links and replication passes already used — so a CV larger than the cap is
  covered over successive syncs and figures are refreshed in turn. Applies to
  works, open peer reviews and DataCite/OpenAIRE software deposits alike. The
  sentinels are enrichment timestamps like `lastVerifiedAt` and stay in the
  public JSON; the canonical JSON Schema (`/schema/cv/v2.json`) gains them.
- **LaTeX export: a URL written inside parentheses** — "title (https://…)" —
  no longer swallows the closing bracket into `\url{}`.

- The preferred **name on your publications** was silently dropped on every
  re-sync (it was never carried across a rebuild). It now survives like the other
  owner-typed profile fields.
- **FORRT/FReD importer aligned with the live dataset.** The dormant
  `scripts/forrt-import.ts` importer (see the "Replication evidence" entry
  above) was written before the live FReD export could be inspected. Verified
  live 2026-09-04: it's an **XLSX workbook** (~4,396 rows), not a CSV, so the
  importer now rejects one outright with a clear conversion message instead of
  silently importing 0 rows. `COLUMN_CANDIDATES` now matches the real header
  directly (`doi_o`/`doi_r`/`ref_o`/`ref_r`/`url_r`/`reported_success`/
  `discipline`/`description`), and a `reported_success` value of `0` (FReD's
  "not classified") is treated as unknown rather than stored as the literal
  string `"0"`. No behavior change for anyone — the table is still empty by
  default.
- **iCite translational fields (clinical-citation count, "is clinical") were
  always empty.** A live production call showed the NIH iCite API returns the
  field-filtered response under camelCase names — `citingClinicalPmids` and
  `isClinicalArticle` — not the snake_case `cited_by_clin` / `is_clinical` the
  client only parsed. RCR and APT were unaffected (their names come back
  unchanged), but the clinical-citation count and "is a clinical article" flag
  silently never populated. The parser now accepts both spellings.
- **Retracted works no longer count toward the figures.** A publication flagged
  as retracted (via the Crossref / Retraction Watch enrichment) was excluded from
  the list when **Hide retracted** was on, but still counted in every figure: the
  RCR mean, the publications-per-year chart, the authorship table and the
  open-access share. It is now excluded from all of them **always**, whether or not
  it is hidden — a retracted work stays listed with its "Retracted" badge when you
  choose to show it, but is never counted as evidence of output. This follows the
  existing rule for non-peer-reviewed items: the list filter is your choice, the
  figures are always strict.

- **BibTeX, RIS and CSL-JSON now carry your corrections.** A publication year or
  journal name you corrected, and your preferred publication name, showed on the
  PDF and the public page but **not** in the `.bib` / `.ris` / `.csl.json` a
  reference manager imports (nor in the RO-Crate bundle or the public page's
  per-work "Cite" button), which read the raw source record. All of them now go
  through the same selection and correction step as the visual renderers, so a
  citation file can no longer disagree with the CV it came from. The same step
  makes the BibTeX and CSL-JSON downloads list exactly the works the CV lists:
  a work hidden from the current view, "hide retracted", "peer-reviewed only",
  the publication order and the "Selected publications" cap all apply.
- **"Newest first" honours a corrected year.** The publication sort read the
  source year, so a work whose year you corrected sat out of order in the editor
  and in every export. It now sorts by the year you see.
- **The account data export is complete.** It now includes the research-consent
  audit trail (when you consented and to which version of the terms), your
  digest and profile-image fields, and the CV record's own state — whether the
  living page is published, its public URL, whether it may be indexed, when it
  last synced and what that sync changed — alongside the document itself.

## [0.3.0] - 2026-08-20

### Security

- Dependency updates closing published advisories: **Next.js** (App Router
  middleware/proxy bypass), **fast-xml-parser** (DOCTYPE entity-expansion limits),
  **Auth.js / `@auth/core`** (email-normalizer homoglyph `@` bypass, a critical),
  plus **postcss**, **nanoid** and **esbuild**. Known advisories affecting SigmaCV
  went from 19 to 7, with none critical; the remainder have no published fix at any
  version and are tracked upstream.

### Added

- **Study pre-registrations now get their own section.** Pre-registrations you've
  deposited (OSF Registries and other registries) are recognised as a first-class
  open-science output and listed under a dedicated **Pre-registrations** heading
  instead of being lumped into "Other". Detection uses the registration's
  authoritative type (DataCite `StudyRegistration`, surfaced via OpenAlex), not a
  title guess — so it works even when the pre-registration is titled after the study.
  The section only appears when you have one, and re-localises across all ten locales.

- **Export your CV as a self-contained HTML page (`.html`).** The Documents group
  in Export now offers HTML alongside PDF / Word / LaTeX / Markdown. It's a single
  standalone file — CSS and fonts inlined, the profile photo embedded — that opens
  offline and can be hosted anywhere, rendered with your selected template. This is
  distinct from **Publish** (a living public page that re-syncs from sources): the
  HTML export is a frozen snapshot you own and self-host.

- **Correct a publication's year or journal/venue.** Citation entries now have an
  "Edit details" control to fix the publication year or the journal name — e.g. set
  a commonly used abbreviation. The edit is applied to the citation data **before**
  it is formatted, so it shows identically in every output (PDF, LaTeX, DOCX,
  Markdown, BibTeX…); each field reverts to the source value when cleared, and the
  source keeps refreshing underneath. Prompted by tester feedback.

- **Set how your own name appears on your publications.** If your data source prints
  your name in a form you don't use — a surname change (maiden → married), or a
  normalisation like "Pacher" for "Nishikawa-Pacher" — you can now set a preferred
  given/family name in your profile. It's applied to **your own** authorship (matched
  to you by your identifier, never by name string) before citations are formatted, so
  it shows identically in every export and stays bolded by the self-highlight. Blank
  parts fall back to the source name; the source data, the identifier match, and the
  "not mine" signal are all untouched. Prompted by tester feedback.

- **Optional AI first-draft for the narrative-CV modules (bring-your-own-key).**
  The R4RI / Royal-Society "narrative CV" modules already showed writing guidance
  and the counts of your relevant outputs; now you can also generate a **first
  draft** for a module from your own visible research outputs. It is
  **bring-your-own-key**: SigmaCV holds no key and presets no provider — you enter
  your own OpenAI-compatible endpoint, model and API key (Mistral, OpenAI,
  OpenRouter, a self-hosted server, anything) and they're sent per-request. The
  endpoint + model are remembered in your browser; the **API key is held only in
  memory for the session — never written to storage** (so there's no clear-text
  key at rest), and you re-enter it next visit. The app's route is a
  **stateless, SSRF-hardened relay** that
  forwards one call to the endpoint you chose and stores/logs **nothing** — no key,
  no prompt. It stays **off until you enter a key**, is **opt-in + consented**
  per-use (a point-of-use disclosure of what is sent — a short, public-only
  summary: the module, output counts and a few titles, never contact details,
  identifiers, abstracts or co-authors), and the result is always labelled "AI
  draft — verify and rewrite" and **never inserted automatically**. The privacy
  notice describes the BYOK model in all ten locales. The draft is now grounded in
  the **specifics** of your work — your self-summary, main research areas, and the
  titles/venues/years of representative outputs — and written as a reflective,
  multi-paragraph first-person narrative (no invented findings, no metrics),
  rather than generic boilerplate. The BYOK form runs at a low sampling
  temperature for faithfulness and notes (in all ten locales) that a stronger
  model gives more faithful drafts — the main lever if a small model invents.

- **The editor now points you to narrative modules that still need writing.**
  When a funder-CV model adds empty narrative modules (R4RI / Résumé for
  Researchers), the **Content** region gently pulses to draw you in; once you open
  it, each **unfilled** module pulses until you've drafted it, and its editor is
  **opened automatically** so the writing box is ready without hunting for the
  chevron. The cue clears the moment a module has prose, and — respecting
  `prefers-reduced-motion` — falls back to a static highlight ring when animation
  is disabled.

- **ORCID entries now show whether an institution verified them.** ORCID
  distinguishes data a **trusted organization** asserted on your record (via the
  Member API) from data you **typed in yourself** — the former is higher-trust.
  SigmaCV now reads each affiliation's provenance and marks org-asserted
  Positions / Education / Distinctions with a green **"verified"** badge (tooltip:
  "Confirmed by your institution via ORCID — not self-entered"). Self-entered
  ORCID entries and OpenAlex-inferred affiliations carry no badge, so a reader can
  tell an institution-confirmed role from an unverified one. Localized in all ten
  languages; additive schema field (`meta.verified`), no `schemaVersion` bump.

- **Honest coverage + attribution transparency.** The tool is now candid about two
  limits reviewers flagged. (1) The Transparency page distinguishes a **self-asserted
  persistent identifier** (your ORCID / a DOI) from an **OpenAlex author id — an
  inferred cluster** that can over-merge two researchers who share a name; works
  matched only by a cluster (not confirmed by your ORCID) are already treated as
  lower-confidence and flagged for review, and the page now says so. (2) A new
  "What it might miss" section — and an inline note in the add-by-DOI panel —
  states plainly that identifier-first matching plus the open sources' own gaps
  **under-represent books/monographs (SSH), non-English, and Global-South
  research**, so a CV may be incomplete, with add-by-DOI as the fix. Localized in
  all ten languages. (The per-item confidence badge, split/lump misattribution
  flagging, and the claim-by-DOI / ORCID-discovery recall paths already existed;
  this makes the tool's honesty about them explicit.)

- **The public page's machine metadata now carries an explicit CC0 reuse licence.**
  A published living CV already served richly-typed JSON-LD (ScholarlyArticle /
  Dataset / SoftwareSourceCode with DOIs + ORCID), FAIR Signposting, and content
  negotiation (CSL-JSON / BibTeX / JSON-LD alongside HTML). It now also declares
  the **exposed bibliographic metadata as CC0** — the open-science norm
  (Crossref / DataCite / OpenAlex release metadata as CC0), so aggregators and
  answer engines can freely reuse the records. Declared as schema.org `sdLicense`
  in the embedded JSON-LD and as a `rel="license"` FAIR Signposting link, always
  present and independent of the owner's chosen CV **content** licence
  (`display.cvLicense`), which continues to appear in the visible footer, the
  JSON-LD `license`, and (when set) its own Signposting link.

- **The CV-model picker's descriptions are now localized in all ten languages.**
  The 58 one-click CV-model layouts (funder calls, public-institution jobs,
  industry/clinical CVs) already had a localized picker, but their one-line
  descriptions rendered in English only. Each is now translated natively across
  the ten supported locales, with the English catalog text kept as the source of
  truth and fallback. Funder / form / standard proper nouns ("ERC", "SciENcv",
  "ICH-GCP", "履歴書", "FDA Form 1572", …) stay untranslated, exactly as the model
  names and funder-specific section headings do. New typed i18n record
  (`src/lib/i18n/cvModelDescriptions.ts`, keyed by model id) wired into the
  picker; a missing locale is a compile error.

- **The no-login preview now flags likely mis-attributions and duplicates too.**
  The anonymous preview editor surfaces the same **"this might not be yours"**
  (same-name over-merge) and **"this looks like a duplicate"** review cues as the
  signed-in editor. The detection always ran in the shared build, but the preview
  had been handed the _public_ projection — which strips those curation hints and
  hides review candidates — so they never reached the editor. It now uses a
  dedicated preview projection (`projectCvForPreview`) that keeps the review
  candidates + their flags while still scrubbing owner-private/contact fields for
  the anonymous viewer. The renderers never emit that metadata, so nothing extra
  appears on the rendered CV.

- **Watch your CV build, source by source.** The no-login preview now streams a
  live search: each of the ~20 open sources appears the moment it responds
  (fastest first), with the Σ mark spinning while slower registries are still out,
  then it settles into the interactive editor. Name-matched sources (national
  funders, trial registries, EPO patents) carry a "review" tag; identifier-matched
  ones are tallied as they arrive. Built on a new `/api/preview/build` NDJSON
  stream — server-side, same-origin, rate-limited, with **no client-side fan-out
  to third-party APIs** — driven by an `onProgress` hook threaded through the
  shared build. Reduced-motion friendly; localized in all ten locales.

- **"Where this came from" provenance panel.** The preview and the editor's sync
  report now show which of the ~20 open sources your CV was built from, with a
  per-source item count — and split into **matched by your ID (added
  automatically)** vs **matched by name (please review)**. Makes the breadth of
  coverage legible (OpenAlex, ORCID, DataCite, OpenAIRE, DBLP, Crossref, Open
  Editors Plus, and the name-matched funders/registries) and is honest about the
  matching basis rather than passing off a name match as confirmed. Built on the
  per-source counts every sync already records; localized in all ten locales.

- **Instant loading screen for the no-login preview.** Clicking "Preview my CV"
  now shows a branded loading animation right away while the CV is built from
  public sources (a few seconds of ~20-source fetch + citeproc), instead of the
  page appearing to do nothing. Implemented as a route-level `loading.tsx` (an
  instant Suspense fallback on the client navigation); the submit button also
  shows a pending state and can't be double-fired into two heavy builds. Motion
  respects `prefers-reduced-motion`. Localized in all ten locales.

- **Patents you list on your ORCID record now populate the Patents section.**
  Any work you've self-asserted as a patent on your own ORCID profile is pulled
  in and **auto-included** (visible by default) — an identifier match at the
  person level (your own iD), unlike EPO patents, which are inventor-name +
  organization matches and stay hidden review candidates until you confirm them.
  When the same invention appears in both lanes (matching publication number),
  the ORCID one wins and the EPO duplicate is dropped, so a patent is never
  listed twice. ORCID rarely stores a structured patent number, so the entry
  shows the title (and year when present); hide any you don't want with the usual
  curation controls.

- **Import a `.bib` file.** Researchers who already keep a clean bibliography
  (Zotero / Mendeley / JabRef BibTeX export) can now start their CV from it: an
  "Import a .bib file" panel in the editor (beside "Add a publication by DOI")
  uploads the file, parses it (BibTeX → CSL-JSON via `astrocite-bibtex`), and
  merges the new works into Publications / Preprints — **deduped by DOI/id** so
  works already pulled from OpenAlex aren't doubled, and reporting how many were
  added / already present / skipped. Ownership is **user-asserted** (like a DOI
  claim), never name-matched — no author name is highlighted, preserving the
  identifier-only highlighting rule. Malformed entries are tolerated (a single bad
  entry doesn't sink the file). Localized in all ten locales.

- **ORCID trust disclosure on the sign-in card.** The one-line "we only read your
  public record" note now expands into a **"What we access — and what we never do"**
  panel spelling out the verifiable facts: read-only access via the minimal
  `openid` scope, **never writes anything back to ORCID**, no password reaches us,
  the sign-in token is discarded after login (never stored), and the project is
  open-source (Apache-2.0) and not-for-profit with export/delete anytime — linking
  to the privacy notice. The same read-only trust line now also appears under the
  sign-in CTA on the SEO landing pages. Localized in all ten locales.

- **No-login interactive preview.** Paste an ORCID iD on the home sign-in card
  (or the ORCID-to-CV page) and land in the **real editor** at `/preview/<iD>` —
  no account, no OAuth — seeded with a CV built from public data. Everything
  visual works anonymously: **curate** (reorder, remove "not mine", show/hide and
  rename sections), **restyle** (template, citation style, metrics, highlight,
  page format), with a **live preview** that re-renders as you edit and a
  Document / Public-page toggle. Only **saving, publishing and exporting** are
  account-gated — a single "Sign in with ORCID" call to action. Lowers the
  try-before-you-trust barrier: you can actually use SigmaCV before granting any
  access. The session is **ephemeral and never indexed** (built on demand, cached
  briefly in memory, `noindex` + robots-disallowed, nothing persisted), runs the
  same public projection the living page uses (so no consent-gated field can
  appear), and every render is same-origin-only + rate-limited per-IP. Friendly
  states for a malformed iD or an ORCID with no public record; if a live re-render
  is rate-limited or fails, an inline notice explains why and the last good preview
  stays put, rather than freezing silently. The build engine is
  shared with the authenticated sync (a new session-less `buildCvFromOrcid`) and
  the preview/thumbnail renders are shared with the signed-in editor, so the two
  never drift. Localized in all ten locales.

- **IndexNow pings for newly-published public pages.** When a CV is published
  with search indexing enabled, the app now notifies IndexNow (Bing, Yandex,
  Seznam, …) so those engines crawl the `/p/<slug>` page promptly instead of
  waiting to rediscover it via the sitemap. Best-effort and fail-soft (never
  blocks or breaks publishing) and production-only. Google ignores IndexNow, so
  this complements — doesn't replace — the sitemap. Domain ownership is proven by
  a public key file at the site root.

- **Zero-downtime redeploys.** Deploying an update used to take the site down for
  the whole build+swap, so anyone visiting mid-deploy got a 502 / "server
  connection error". Now: a new `/api/health` liveness endpoint, a Docker
  `healthcheck` on the app service, and a health-checked Caddy reverse proxy
  (`health_uri /api/health` + `lb_try_duration`) that holds and retries requests
  during a container swap instead of erroring. A new `scripts/deploy.sh` builds
  the new image while the old container keeps serving, then does a fast recreate —
  so `git pull && ./scripts/deploy.sh` ships an update with no visitor-facing
  errors. Use it instead of `docker compose up -d --build`.

- **"Add to my email signature"** for the Living-CV badge (Share menu). One click
  copies the **same linked badge** as the "Copy HTML" snippet, but as **rich
  `text/html`** (via the async Clipboard API) so pasting into Outlook, Gmail or any
  signature editor inserts a **rendered, clickable badge** — not the raw markup the
  plain-text snippets produce. Includes short Outlook paste steps, ending with the
  reliable, version-agnostic fix for the pasted image not being clickable in
  classic Outlook: re-attach the link with **Ctrl+K** (works even with Microsoft
  365 cloud/roaming signatures). Localized in all ten locales.

### Changed

- **Renaming an institution on a Positions/Education entry is now discoverable.**
  The institution shown beside a role (e.g. "Vienna University of Technology",
  "Paris Institute of Political Studies") is now itself a control: clicking it opens
  "Edit details" and drops the cursor straight into the rename field, so you can set
  the name your institution actually uses ("TU Wien", "SciencesPo"). The rename
  already worked but was buried in a closed disclosure that testers didn't find; the
  stored override and its revert are unchanged. Prompted by tester feedback.

- **Custom sections are now discoverable.** You could always add your own free-text
  section — your own heading plus running prose, added as many times as you like —
  but it appeared in the add-section menu under its old default title "Statement", so
  people didn't realise they could add "something the preset sections don't cover".
  It's now called **"Custom section"** throughout — the menu button _and_ the section
  it creates (which opens expanded, ready to rename) — with a hint explaining what
  it's for. The underlying capability (add / rename / reorder / hide, multiple
  instances) is unchanged. Prompted by tester feedback.

- **The offered field-normalized metric is the NIH iCite RCR — the FWCI-derived
  MNCS was dropped as unreliable.** Author-level field normalization first replaced
  the arithmetic mean of per-work FWCI (an "average of ratios" that over-weights
  low-citation fields/years and is outlier-dominated) with an **MNCS as a ratio of
  sums** — Σ observed ÷ Σ field/year-expected citations (Waltman et al. 2011). But
  the expected baseline is recovered from OpenAlex's per-work FWCI as `e_i = c_i /
FWCI_i`, which is `0/0` for an **uncited** work — so the MNCS could only be
  computed over CITED works, silently excluding uncited and very recent works and
  biasing the score **upward** (a true MNCS counts uncited works in the
  denominator). Rather than surface an inflated headline, both the MNCS and the
  mean-FWCI are now **computed and stored but no longer offered**. The offered
  field-normalized measure is the **NIH iCite RCR** (biomedical, PMID-keyed; the
  NIH-sanctioned mean, which does not have this cited-only limitation), captioned
  with its coverage count and a small-sample caveat below ten works. **2-year mean
  citedness** stays demoted and flagged as not field-normalized. Metrics remain
  **off by default**, and the "responsible metrics" preset selects the RCR mean.

- **The metric picker is now responsible by default.** The field-normalised
  measure (the NIH iCite RCR) is shown directly as the low-friction default, while the
  DORA/CoARA-discouraged **author-level counts** (h-index, i10, works/citation
  totals, 2-year mean citedness) sit behind an explicit acknowledgment
  ("discouraged for assessing individuals — DORA and CoARA") rather than as
  neutral peers. Every metric carries a visible one-line "how to read this"
  caption at the point of choice. An already-selected count stays visible and
  editable (the gate opens automatically), so no existing choice disappears.

- **Patents are de-duplicated by patent family, so one invention isn't listed
  once per country.** The same invention filed in several jurisdictions
  (e.g. US + EP + WIPO/PCT + JP) is published by EPO OPS as separate documents;
  the Patents section now collapses those equivalents into a **single entry**
  using the DOCDB simple patent-family id (falling back to the publication number
  when a record carries no family id, so unrelated patents are never merged).
  Cross-jurisdiction coverage stays worldwide — the CV just stops repeating the
  same invention.

- **Homepage hero repositioned around what SigmaCV does that a reference manager
  can't.** The headline now leads with **one ORCID iD → your CV in every funder's
  format** (NIH, ERC, MSCA, NSF, JSPS — switch citation style once and every
  reference reformats) and a **public page that keeps itself up to date**, and
  names the audience it's built for (researchers who rebuild their CV for every
  grant, in Word and LaTeX alike). Copy only — same sign-in flow. All ten locales.

- **The "publish a public page" nudge now appears after you export, not on first
  import.** Previously it was an onboarding prompt shown right after the initial
  sync — when the CV is still raw, un-curated source data — so people dismissed it
  or published a half-finished page. It now fires after a successful document
  export (PDF / DOCX / LaTeX / Markdown), i.e. once the CV is presentable and
  you're about to share it, with copy tied to that moment. Still dismissible,
  never auto-publishes, and never shown once the page is live. (Data and grant-CV
  exports don't trigger it.) Re-localized in all ten locales.

- **Search-engine indexing is now a prominent, explained choice when you publish.**
  Making a published page discoverable in Google was a quiet checkbox most people
  never noticed (only a fraction of published pages were indexable). It's now an
  emphasised control with a one-line "this is how people find your work" benefit
  note. It stays **opt-in and off by default** (GDPR/APPI) — the choice is just
  informed now, not buried. Localized in all ten locales.

- **More descriptive page titles + descriptions (SEO).** Bing Webmaster Tools
  flagged the `/about` and `/contact` titles as too short (e.g. "About —
  SigmaCV") and the Chinese homepage's meta description as too short. The About
  and Contact `<title>` tags are now descriptive in all ten locales, and the
  zh-CN homepage description is fuller.

### Fixed

- **figshare items no longer appear on your CV.** Publishers deposit each article's
  supplements to figshare as separate records ("Additional file 1 of…", "Additional
  file 1: of…", a bundling collection, …), which OpenAlex mis-typed and scattered into
  Publications / Preprints / Other. Earlier fixes matched them by title, but the title
  format varies (a stray colon was enough to slip through), so figshare deposits are now
  dropped wholesale — by their DOI, no title guessing — from **every** section, including
  Datasets & Software (both the OpenAlex and DataCite/OpenAIRE feeds). Takes effect on the
  next re-sync.

- **The editor list now follows your chosen publication sort.** When "Sort
  publications" is set to anything other than "Custom" (e.g. "Newest first"), the
  Publications/Preprints lists in the editor now re-order to match — so a
  freshly-synced paper appears where it will actually render (at the top for
  "Newest first"), instead of being appended to the bottom by its sync order. While
  an automatic sort is active those sections show a short note and hide the manual
  ↑/↓ (and drag) controls, since the sort — not the dragged position — decides the
  order; switch back to "Custom (as arranged)" to reorder by hand. The rendered CV
  was already correct; this aligns the editor with it. (Sections without a sort
  option are unaffected — new entries there still append and are reordered manually.)

- **Journal supplement artifacts from OpenAlex are now dropped entirely.** The same
  Springer/BMC "Additional file N of <article>" figshare deposits (and Nature/Springer
  "Supplementary information/tables/…") that DataCite already drops from Datasets &
  Software **also** arrive from OpenAlex — as their own records (mis-typed
  `article`/`dataset`/`other`, often duplicated across versioned + unversioned DOIs),
  plus the figshare **Collection** (`…figshare.c.…` DOI) that bundles them under the
  paper's own title. They are publisher artifacts of a paper that is already listed
  from its journal record, never outputs of their own, so SigmaCV now omits them from
  the CV entirely (they no longer clutter Preprints, Other Research Outputs, or
  Datasets). The genuine journal article is unaffected, as are real repository
  preprints (arXiv/bioRxiv) and normal figshare datasets with ordinary titles.

- **Journal supplementary material no longer shows up as a dataset.** Springer /
  BMC mint a figshare DOI for each "Additional file N of <article>" (and a figshare
  **Collection** grouping them under the paper's own title); DataCite indexes these
  against your ORCID, so they were landing in the **Datasets & Software** section as
  if they were standalone outputs. The DataCite client now drops journal-supplement
  records — "Additional file N of …" and "Supplementary information/tables/…" titles,
  plus figshare Collections — so the section shows real datasets/software only. Any
  genuine data inside a collection is its own DataCite record and still appears; real
  figshare datasets with normal titles are unaffected.

- **Social-share cards now show each page's own title, not the homepage's.** The
  site-wide layout set the OpenGraph/Twitter title + description to the homepage's,
  and Next.js cascades that to every page without its own — so sharing a landing
  page, guide, or glossary term (e.g. `/orcid-to-cv`, `/phd-cv`) on LinkedIn, X or
  Slack showed the generic homepage card. The layout now carries only page-neutral
  OG/Twitter defaults; the homepage keeps its own card, and every other page uses
  its already-correct per-page title + description.

## [0.2.0] - 2026-06-23

### Added

- **Three more bundled display faces** (SIL OFL, latin subset, embedded as
  `@font-face` data URIs like the existing three): **Space Grotesk**, **Newsreader**
  and **Fraunces**, used by the field public-page styles. `npm run fetch-fonts`
  regenerates them.

- **Three field-tuned public-page styles: "Codex", "Ledger" and "Atelier"**, for
  the disciplines the existing styles served least well.
  - **Codex** — for the **humanities**: a printed monograph in ivory book stock,
    old-style serif, a hardback oxblood book-spine in the left gutter, fleuron
    section marks and a drop-capped opening; your own (identifier-matched) name is
    set in oxblood small-caps. Pairs naturally with a books-first order and a
    notes-bibliography citation style.
  - **Ledger** — for **economics / quantitative social science**: a working paper.
    A navy-ruled cover masthead, an "Abstract"-labelled summary, numbered sections,
    monospace tabular detail and faint ruled baselines; your own name is cited in
    navy under a dotted rule.
  - **Atelier** — for **the arts, design & architecture**: a gallery portfolio.
    Bright gallery stock, an oversized display name, a museum-matted portrait,
    wide-tracked clay section labels and generous space; built to look complete
    from a hand-curated record (these fields have no open data source).
  - All three are restrained, DORA-safe, CSS-only and fully static under
    `prefers-reduced-motion`/print; credible-group (never show the mascot, never
    affect any export). Pick them under **Design → Public page style**.

- **Two more credible public-page styles: "Hanko" and "Pharmacopoeia"**, extending
  the field-built credible end of the catalogue alongside Posology.
  - **Hanko** — a Franco-Japanese editorial style: an ukiyo-e ink world, a
    monochrome sumi woodblock where each section's Japanese name is brushed in stroke
    by stroke beside the heading, over a faint Fuji and seigaiha band, an enso,
    drifting ginkgo and a single vermilion seal; your own (identifier-matched) name
    is signed under a fine vermilion rule.
  - **Pharmacopoeia** — an apothecary monograph: warm parchment under a faint
    hexagonal benzene-ring lattice, a double-ruled label masthead with a benzene
    watermark, hexagon-bulleted headings, and your own name picked out with a
    translucent amber highlighter.
  - Both are restrained, DORA-safe (no metric enlarged or coloured for emphasis),
    CSS-only and fully static under `prefers-reduced-motion`/print; like the other
    credible styles they never show the mascot and never affect any export. Pick
    them under **Design → Public page style**.

- **New "Posology" public-page style** — a credible flagship for the living public
  CV (`/p/<slug>`), built from a pharmacology dose–response (sigmoid) curve that
  doubles as the logistic function and the shape of a Σ. A thin teal curve in the
  left gutter draws itself in on load (with an EC₅₀ inflection marker), the
  page is set on faint clinical squared paper under a large Σ watermark, each
  section heading carries a data-point node, and the account holder's own
  (identifier-matched) name is stamped in a vermilion hanko seal. Restrained,
  DORA-safe (no metric is enlarged or coloured for emphasis), CSS-only, and fully
  static under `prefers-reduced-motion`/print. Like the other credible styles it
  never shows the mascot and never affects any export. Pick it under **Design →
  Public page style**.

- **US Letter page size.** A new "Page size" choice lets you export and preview on
  **US Letter** (8.5×11in) instead of the A4 default — the standard for North
  American academic and job applications. It sets the PDF/print paper and the
  WYSIWYG preview width together; the content column is unchanged, so only the
  paper (and where pages break) differs. Localized in all ten languages.

- **Side-by-side or stacked editor preview.** A new desktop toggle lets you put
  the live preview beside the editor (default) or stacked below it — handy on
  narrower laptop screens or when you want a full-width editor and preview. Your
  choice is remembered across sessions. (Phones keep the existing Editor/Preview
  tab switch.) Localized in all ten languages.

- **Import from JSON Resume.** Already have a CV in the popular
  [jsonresume.org](https://jsonresume.org) format? Paste it or upload the `.json`
  in the Profile editor and SigmaCV pulls in the parts open research data can't
  supply — work history, education, skills, awards, languages, volunteering,
  projects, and references — and fills any empty header/profile fields. It's
  strictly **additive**: it never overwrites data you already have, and it skips
  publications (those come from OpenAlex/ORCID, so importing them would just
  duplicate your work). Runs entirely in your browser; localized in all ten
  languages.

- **Private notes — a scratchpad only you can see.** The Profile editor now has a
  free-text notes field for drafts, reminders, and todos (e.g. "ask a co-author
  before publishing", "add the 2025 talk"). It lives in your saved CV but is
  **never rendered, exported, or published**: it's stripped at the single public
  gate, so it can't leak onto your public page or into any machine download
  (JSON / CSL-JSON / BibTeX). Optional, localized in all ten languages.

- **Your evidence, surfaced under each narrative module.** Below the writing prompt
  on each "Résumé for Researchers" section, the editor now shows the relevant
  outputs you already have — e.g. "You can draw on: 32 Publications · 6 Datasets &
  Software" under Contributions to knowledge, or your supervision and teaching
  counts under Contributions to individuals — so you can weave concrete
  contributions into the prose instead of recalling them from memory. It counts
  only what's actually on your CV (hidden / "not mine" items don't count),
  editor-only, localized in all ten languages.

- **Writing guidance for narrative-CV sections.** The four "Résumé for Researchers"
  / R4RI narrative modules (contributions to knowledge, to individuals, to the
  research community, and to society) now show a short prompt in the editor
  describing what belongs in each — a narrative CV is hard to start from a blank
  box. It's editor-only guidance (never rendered on your CV), localized in all ten
  languages, and only appears on those four modules (free-form prose sections are
  left untouched).

- **Manual page breaks for the PDF.** Each section in the content editor now has a
  "New page" toggle: turn it on and that section starts on a fresh page in the
  PDF/print export (e.g. begin Publications on its own page). It complements the
  automatic page-flow (which already keeps a heading with its first entry and never
  splits an entry) by giving you control over where a new page reads best. The
  first section never forces a break (no blank leading page); on-screen and the
  living public page are unaffected.

- **New public-page style: "Chronicle".** An archival, strictly monochrome career
  register — deep ink on aged paper, a classic serif with old-style numerals, a
  double-rule masthead and small-caps section labels. Its signature is a dated
  timeline for your Positions and Education: each role's years sit in a left margin
  against a hairline rule with a node tick, reading like a printed record of a
  career. Deliberately uses no accent colour (even the ORCID mark is rendered in
  ink). Public page only; like every showcase style it never touches your exports.

- **"What's new" entries are now clickable.** Each title in the living page's
  "Recently added" line links straight to that entry in the page above, where you
  can read the full citation and open its abstract, cite and full-text tools. The
  jumped-to entry is briefly highlighted. Every CV entry now carries a stable
  anchor; it's a same-page link (no JavaScript) and never appears on exports.

- **"Review new works before they appear" (opt-in).** A new design toggle changes
  how re-syncs treat works they've never seen. By default SigmaCV keeps adding
  newly-found publications automatically (the living-CV behaviour). Turn this on and
  each new work is instead held back as a review candidate — hidden from your CV and
  public page, badged "New" in the editor — until you confirm it with "Show" (or mark
  it "not mine"/"keep hidden"). It never touches works you've already curated, and
  never affects your first import. Localized in all ten languages.

- **A "What's new" line on the living public page.** Next to the "Updated …"
  line, a published page now shows the works your most recent sync actually added
  (e.g. "Recently added: <title> · <title>") — concrete proof to a visitor that the
  page keeps itself current. It lists only confirmed, still-visible additions
  (never unconfirmed review candidates, never anything you've since hidden, and
  never the first import), and like the rest of the living-page footer it never
  appears on exports. Localized in all ten languages.

- **Terms of Use.** A new `/terms` page (and `/[locale]/terms` for the other nine
  languages) sets out the contract for the hosted service that the privacy notice
  already presupposed: acceptance, what the free/open-source service is, accounts
  and eligibility, your content and the limited licence you grant to host and
  display it, acceptable use, a disclaimer that auto-generated CV data (from
  OpenAlex/ORCID/Crossref/DataCite) must be reviewed before you rely on or publish
  it, an "as-is" no-warranty clause, limitation of liability, suspension and
  termination, changes, intellectual property (the code stays under its open-source
  licence on GitHub; the SigmaCV name/branding do not), a pointer to the privacy
  notice, and governing law (Japan, where the operator is established, while
  expressly preserving the mandatory consumer-protection rights of your country of
  residence — e.g. in the EU). Linked from the site footer next to Privacy, listed
  in the sitemap with reciprocal hreflang, and localized into all ten languages.

- **Per-publication structured data on the living public page.** The public page's
  JSON-LD now describes each visible work as its own machine-readable entity —
  publications, preprints and conference papers as `ScholarlyArticle`, and the
  datasets/software section as `Dataset` / `SoftwareSourceCode` — each keyed by its
  DOI (`https://doi.org/…`) with the year, venue and an open-access flag, and
  attributed to the account holder. This makes a published CV's outputs
  discoverable by search and answer engines (e.g. Google Dataset Search) and lets
  them attribute the works to the right researcher, on top of the existing
  Person/ProfilePage identity. No effect on exports; nothing new is shown on the
  page itself.

- **A "PubMed" link on the living public page.** Each publication that carries a
  PubMed id now shows a small "PubMed" link alongside the existing Cite / Full
  text / Abstract tools, next to the DOI — a one-click jump to the record on
  PubMed for biomedical readers. Public page only (never on exports), and only
  when the id is present.

- **A "research output" summary (opt-in).** A new design toggle shows a compact
  breadth-of-output line in the research-summary block — counts by type for the
  outputs you actually have (e.g. "12 Publications · 3 Datasets & Software · 2
  Patents"), drawn only from your visible items. It reframes output as the breadth
  of your contributions rather than a single headline number, in keeping with
  responsible-assessment (R4RI/DORA) framing. Off by default; like the rest of the
  summary block it follows the block's placement, and the labels are localized.

- **Deep-linkable section headings on the living page.** Each section heading now
  has a stable id and a quiet "#" permalink that appears on hover (or keyboard
  focus), so a visitor can copy a link straight to your Publications, Grants, or
  any other section. It's a screen-only navigation aid — accessible (the link is
  announced with the section's name) and never printed, so exports are unchanged.

- **An "Our promises" trust statement.** The Transparency page now opens with a
  short, plain list of the things SigmaCV will never do — never email your
  co-authors on your behalf, never sell your data or show ads, never paywall your
  own data, never inflate your numbers, never publish anything without your
  say-so, never guess who you are from your name — closed by an open-source link
  so anyone can verify them in the code. A one-line version, with a link to the
  page, now also appears in the Publish panel, right at the moment you decide to
  make your CV public. Localized in all ten languages.

- **A "Font size" control in the design panel.** A new size selector (85%–120%)
  scales the whole CV's typography up or down in proportion — every section's
  headings, name, body and gaps grow or shrink together — so you can fit more on a
  page or make a short CV more generous, in both the editor preview and the export.
  It's independent of (and composes with) the existing Density setting.

- **A QR code on your exports that links to your living public page.** Opt-in (off by
  default) and only available once you've published a public page: a small QR code plus
  a "Live version" link is added to the bottom of your PDF and HTML exports, your DOCX
  (as an embedded image) and your LaTeX (via the `qrcode` package), and as a plain
  autolink in Markdown — so a printed or PDF CV always points back to the always-current
  online one. The QR encodes only your public page URL (no personal data or tokens), and
  it's never added to the parser-safe ATS template. Turn it on under Design → Document
  layout.

- **Icons for your contact details and profile links.** Your email, phone, address
  and website now show a small icon, and each profile link gets the right icon for
  its service — GitHub, LinkedIn, ORCID (in its signature green), Google Scholar,
  X, Mastodon, ResearchGate, YouTube, Bluesky — detected automatically from the
  link, with a neutral globe for anything else. A bare link with no label is also
  named for you ("GitHub" instead of a raw URL). The icons are monochrome so they
  match each template and the dark public-page styles, decorative (the text stays
  fully readable to screen readers and résumé parsers), and omitted from the
  parser-safe ATS template. The plain DOCX/Markdown/LaTeX exports gain the cleaner
  auto-labels (no icons).

- **Your public CV is now a research hub people can cite from and subscribe to.**
  Six additions to the living public page (`/p/<slug>`):
  - **Cite any publication in one click.** Every work gets a quiet "Cite" disclosure
    that downloads that single reference as BibTeX, RIS, or CSL-JSON — no need to grab
    the whole bibliography.
  - **Import straight into your reference manager.** Every publication carries embedded
    COinS metadata, so Zotero's (or Mendeley's) browser connector detects them all and
    lets you select and import several at once (the Google-Scholar-style multi-select).
    A quiet line at the foot of the page now points visitors to this, so the feature is
    discoverable and not just hidden in the markup.
  - **Follow a researcher's output by RSS/Atom.** Each living page now publishes a
    feed at `/p/<slug>/feed.xml` of recent works, auto-discovered by feed readers.
    A "Subscribe" control on the page opens to reveal the feed URL to paste into your
    reader (rather than just opening the raw feed XML, which browsers can't subscribe
    to on their own).
  - **An automatic "Research areas" summary.** An opt-in chip row of your most
    frequent fields, computed from open data (not a self-reported skills list, and
    excluding works you've hidden or marked "not mine"). Off by default.
  - **Read the abstract and jump to the open-access full text** inline under each
    work, as no-JS disclosures and links. An expanded abstract reads as a contained
    callout card (an accent left edge + a faint panel) rather than a wall of text down
    the left margin. Abstracts come from OpenAlex, and any it is missing are now
    gap-filled from Crossref — so the "Abstract" toggle appears on many more works
    (filled on a sync and kept across re-syncs).
  - **Pin "Selected publications."** Star individual works in the editor to float
    them to the top of their section with a quiet "Selected" mark; the pin survives
    re-sync.
  - **Filter a long publication list by year, work type, or open access** with
    server-rendered facet links (e.g. `?since=2021&type=review&oa=1`) — no JavaScript
    required. Work-type chips (Articles / Preprints / Reviews / Conference / Books /
    Datasets) appear only for the types you actually have.

  Everything here is localized in the ten supported languages, stays off every
  exported PDF/DOCX/LaTeX, and respects the page's strict no-JavaScript security
  policy.

- **Move — or hide — the research summary.** The block under your name (the metrics
  strip, the publications-per-year chart and the authorship breakdown) now has a
  placement control: keep it in the header (the default, unchanged), give it its own
  titled section right after your summary, push it to the end of the CV, or hide it
  entirely. When it stands on its own it gets a real heading (default "Research
  summary", and you can rename it), so it reads as its own section and is reachable
  by screen-reader heading navigation instead of being buried in the page header.
  Existing CVs are unaffected until you change the setting. Localized in all ten
  languages.

- **A gentle nudge away from a metrics-heavy header.** The editor's metrics
  section now opens with a short, DORA-aligned line — metrics are optional, and
  readers tend to weigh your narrative and the work itself over scores, so show
  them sparingly — with "DORA" linked to the declaration. And if you switch on
  four or more metrics at once, a quiet callout appears suggesting a shorter strip
  reads better and keeps the focus on your work. Neither removes any choice — they
  just steer toward a calmer header at the moment you're deciding. Localized in all
  ten languages.

- **Signing in now tells you what's happening.** If a sign-in fails (an OAuth
  hiccup, a denied permission, a provider being down) you land on a clear, friendly
  page that explains what went wrong and offers to try again, instead of a bare
  fallback. The sign-in buttons show a "Signing in…" state while they work (so the
  page never looks frozen and a double-click can't double-submit), and the email
  magic-link flow ends on a "check your inbox" confirmation. Localized in all ten
  languages.

- **Exporting shows progress — and tells you if it fails.** The Export button now
  shows an "Exporting…" state while your file is being produced (the PDF render can
  take a few seconds) and a failure surfaces a message in-app instead of dumping a
  raw error page. Localized in all ten languages.

- **A friendly page when a public CV link doesn't resolve.** Following a mistyped
  or unpublished `/p/…` link, or hitting the rate limit, now shows a small branded
  page with a way back to SigmaCV, rather than a bare line of text.

- **An optional SigmaCV-logo mascot that travels your living page.** Turn on a
  single little **SigmaCV logo** (the Σ mark, brought to life) that **rides down the
  left of the page with the scroll** and **changes its hat to match the section
  you're reading**: a mortarboard on Education, a coin on Grants, a microphone on
  Talks, a star on Awards, goggles on Datasets, a lightbulb on Patents, and more.
  There's just **one** mascot per page, and it's **skinned to each style's
  atmosphere** (a neon Σ on Cyberpunk, a brass Σ on Clockwork, a pixel Σ on
  Arcade…). It's available on **all the animated styles** — never on the credible
  styles (Folio/Meridian/Trajectory/Lumina) or in any export — **off by default**,
  100% CSS-only (no JavaScript, even for this), decorative (`aria-hidden`), and
  hidden automatically for visitors who prefer reduced motion, on narrow screens,
  and in print.

- **We now flag publications that may not be yours.** Open databases like OpenAlex
  match papers to authors automatically and, to avoid missing any, lean toward
  over-merging — so a paper by a different researcher with a similar name can land
  on your profile (most common for widely-shared and non-Latin-script names). SigmaCV
  now spots these: when a work was matched only by an OpenAlex author profile (no
  confirming ORCID) **and** it disagrees with the rest of your record — it shares
  **no co-authors** with your other work, plus either a clearly **different research
  field** or an **institution you've never been affiliated with** — it gets a calm
  "Review" badge that explains exactly why, and a count in the "Needs your attention"
  checklist. Nothing is ever removed automatically: confirm it with **"Yes, it's
  mine"** (it stays, and we stop asking), mark it **"not mine"**, or hide it — and if
  you share a common name and see several, **"They're all mine"** clears them in one
  click. The check is deliberately conservative (it would rather miss a few than
  wrongly question a paper that's yours), uses only your own profile signals (never
  any inference about names or origin), and these flags never appear on your public
  page or exports.

- **Three richly-animated styles for your published living page.** **Arcade** (a
  bright retro-platformer stage with parallax clouds, spinning coins, and entries
  that jump into place), **Meadow** (a hand-painted pastoral scene with rolling
  hills, a breathing sun, drifting clouds, and falling petals), and **Cyberpunk**
  (a neon-noir city with falling digital rain, a chromatic-aberration glitch on
  your name, and holographic shimmer). All original art — genre homages, not the
  trademarked works that inspired them. As always: 100% CSS-only under the strict
  no-JS CSP, accent-aware, full reduced-motion fallback, and never affects exports.

- **A "Clockwork" steampunk style for your published living page.** A dark
  brass-and-iron look where electric cords hang from a ceiling rail with glowing
  Edison bulbs that gently sway, brass gears turn slowly behind the page, your name
  sits on an engraved brass nameplate, and each entry is marked with a rivet. Like
  every public-page style it is 100% CSS-only under the strict no-JS CSP, tints its
  lamp glow with your accent colour, ships a full reduced-motion fallback, and never
  affects exports.

- **Four new styles for your published living page.** The public page (`/p/[slug]`)
  gains four polished, credible looks designed to read well to a hiring committee —
  **Folio** (a typeset scholarly-journal feel in warm serif), **Meridian** (austere
  Swiss/monochrome minimalism with numbered sections), **Trajectory** (a career
  timeline with a milestone rail), and **Lumina** (a refined dark cinematic stage) —
  surfaced at the top of the style picker. Each is 100% CSS-only under the page's
  strict no-JS CSP, rides your chosen accent colour, ships a full reduced-motion
  fallback, and never affects exports (PDF/DOCX/LaTeX stay on your document template).

- **Your public CV now links to co-authors who are also on SigmaCV.** When a
  co-author on one of your works has published their own search-indexable SigmaCV
  page, your public page's structured data (schema.org JSON-LD) now expresses that
  collaboration as a `knows` link to their profile — building a discoverable web
  of researcher CVs for search and AI answer engines. Matching is by **ORCID
  identifier only** (never by name), and a co-author is linked **only if they
  opted their own page into search indexing** — the same consent that lets search
  engines find their page. Nothing changes visibly on the page, and a co-author
  who unpublishes or turns off indexing is delinked automatically.

- **A "Living CV" badge for your README, site, or email signature.** Once your
  page is published, the publish panel has a new **"Get a badge"** section: a small,
  always-current SVG badge (a standard pill, a compact chip, or a richer card with
  your name and the month it last synced) that links back to your living public CV.
  Pick a style and light/dark/auto theme, preview it live, and copy a ready-made
  **Markdown / HTML / image-URL** snippet — plus a downloadable **QR code** for
  posters, slides, and business cards. It shows only your already-public data
  and **stops working the moment you unpublish**, it makes no third-party requests,
  and it is **deliberately metric-free** (no h-index or citation count) in keeping
  with the project's DORA stance — it advertises openness and freshness, not a rank.
  The badge also carries the same FAIR Signposting links as the public page, and
  the panel chrome is localized across all ten languages.

- **Edit a position's institution and dates, too.** Each position and education
  entry now has an **"Edit details"** panel to correct the **institution name** and
  the **start/end year** — with an **"Ongoing"** toggle for current roles. Like the
  role field, your edits are kept across re-syncs (the source value refreshes
  underneath, one click reverts), and the date range now reads in your CV's
  language ("present"/"until" localized across all ten languages and every export).
  Editing the institution name shows it verbatim (its automatic ROR link steps
  aside for your wording). Entries from before this change show "Re-sync to edit
  dates" until their next sync.

- **Your CV refreshes itself when you open the editor.** Opening `/cv` now
  re-syncs from the open sources in the background when your CV has gone stale
  (more than ~12 hours since its last sync) — your saved CV appears instantly and
  the “what’s new” banner shows up if anything changed. No waiting, and frequent
  visits don’t re-sync needlessly.

- **A clearer “what’s new” after a sync.** The post-sync banner now leads with the
  items that need a decision: **“N to review”** is a button that jumps straight to
  each review candidate (and cycles through them), while newly auto-included items
  stay quiet. When a sync brings in many items at once, the list collapses to
  per-section counts (“Publications 9 · Grants 4”) with a “+N more”, so a big sync
  never floods the editor. Localized in all ten languages.

- **The homepage marks publishing as optional.** Step 04 (“Publish a living page”)
  now carries an **“Optional”** badge — the first three steps already produce a
  complete CV. Localized in all ten languages.

- **A fillable “Role / title” for each position.** Positions and education entries
  now carry the **role/title as its own field** — pulled from ORCID when available
  (e.g. “Assistant Professor”), and an inviting **“Add your title…”** blank to fill
  when a source (such as an OpenAlex-inferred affiliation) doesn’t provide one. Your
  edit is kept across re-syncs while the source value keeps refreshing underneath
  (one click reverts to it), and the institution and dates stay sourced from
  ORCID/ROR. The role is stored as structured data, not just text. Localized in all
  ten languages.

- **Animated showcase styles for your public page.** Your living public CV page
  (the shareable `/p/…` link) can now use one of **nine optional animated styles**
  — Prism, Pop, Neon, Synthwave, Terminal, Riso, Aura, Mesh and Marquee — chosen
  in the editor under **Design → Public page style**. They are **web-only and
  never change your PDF, DOCX or LaTeX exports** (those stay clean); each adapts
  to your chosen accent colour, font and photo, ships a `prefers-reduced-motion`
  fallback, and renders under the same strict no-JavaScript page security policy.
  The default stays **“Match my document.”** A new **Document / Public page**
  toggle on the editor preview shows exactly how the page will look. Localized in
  all ten languages.

- **The homepage now shows the living public page.** A fourth **“Publish a living
  page”** step in the “How it works” flow introduces the re-syncing public page —
  with an animated preview of the optional showcase styles and a clear “online
  only; exports stay clean” note. Localized in all ten languages.

- **A light/dark theme toggle.** The site followed your OS appearance with no way
  to override it. It now **auto-detects and applies your OS preference**, and a
  compact **sun / moon** toggle in the homepage nav, the shared header, and the
  editor top bar lets you switch — your choice persists across visits (until then
  the page keeps following the OS, and the highlight tracks it if the OS flips).
  A tiny pre-paint script applies the theme before the first render, so there's no
  flash of the wrong theme — and because it's static and allow-listed by its hash
  in the CSP, the marketing pages stay statically rendered. If JS is off (or the
  script is ever blocked), dark mode still follows your OS, so nothing regresses.

- **A shared header and footer now connect every page.** The marketing and
  reference pages — the SEO landing pages, guides, glossary, examples, and the
  About / Privacy / FAQ / Accessibility / FAIR / Transparency / Principles pages —
  were previously dead ends: no top bar, no way to reach the guides, sign-in, or
  each other without the browser back button. They now share a sticky header (a
  clickable brand back to home, links to Guides / Examples / About, the language
  switcher, and a **Build my CV** call to action) and a full footer (every
  secondary destination). Localized across all ten languages; the header stays
  statically rendered, so the crawlable pages keep their SEO. The homepage keeps
  its own hero-integrated nav and footer, which the shared chrome is styled to
  match.

- **Clearer trust at the two moments that matter most.** The sign-in card now states,
  right under the ORCID button, that we only read your public ORCID record — never
  post, never write anything back. And the **Publish** control now spells out what
  becomes public (your name, ORCID, and the publications you've kept) and that your
  email, phone, and location stay private unless you opt in — shown _before_ you
  publish, not after.

- **Calmer review cues.** The ⚠ warning badge is now reserved for a genuine ORCID
  _conflict_ (a different iD on the matching author). Works that are probably yours —
  listed in your ORCID record, or matched to you by name and organization — get a
  quiet, neutral **Review** chip instead, so the editor stops looking alarming about
  records that are most likely fine. The **Buy me a coffee** link also now explains,
  on hover, that SigmaCV is free and not-for-profit and a coffee helps cover its
  running costs.

- **Your published CV page now shows it's a _living_ page.** A public `/p/…` page
  carries a visible "Updated _<date>_ · updates automatically" line, so a visitor
  (a hiring committee, a collaborator) can see at a glance that it's current — the
  whole point of a living CV, which a static PDF can't convey. The page also now
  emits schema.org structured data (with a `dateModified`) whether or not you've
  opted into search indexing — so tools and assistants you deliberately share the
  link with can read a structured profile (search engines still stay out unless
  you opt in).

- **A share moment when you publish.** Once your page is live, the Publish menu now
  shows the link prominently with one-tap **Open page** / **Copy link** and a nudge
  to add it to your ORCID record, website, or email signature — so the living page
  is something you actually share. Copying now announces itself to screen readers,
  and a failed publish/unpublish is surfaced instead of silently swallowed.

- **The re-sync digest now points at your living page.** When your CV is published,
  the "new entries" email leads with a link to your public page — the thing you
  share — with the editor link kept as the secondary "review and curate" action.

- **PDF exports are now tagged (accessible).** The exported PDF carries a proper
  structure tree (headings, lists, links) and a document outline derived from the
  CV's semantic HTML, plus its language — so screen readers can navigate it and it
  reflows, instead of being an untagged flat page. No change to how the PDF looks.

- **Auto-save in the editor.** Curation and styling changes now persist
  automatically a moment after you stop editing — no need to click Save. Edits
  are coalesced into a single write (debounced, well under the save rate limit),
  and the browser warns before you leave the page with an unsaved change still
  in flight. The Save button stays as an immediate-save fallback and a clear
  saved/saving indicator; a failed save keeps your changes pending (no silent
  data loss, no retry storm) and re-tries on your next edit.

- **"Needs your attention" checklist now jumps you to the item.** Each row of
  the editor's CV-health panel (review candidates, possible duplicates, ORCID
  conflicts, shown retracted works) is a link: clicking it expands the relevant
  section and scrolls the first such entry into view (duplicates open their
  compare panel), instead of leaving you to hunt through collapsed sections.

- **"Keep hidden" for review candidates.** An ORCID-listed work OpenAlex didn't
  attribute (or a name+org-matched grant/trial) can now be triaged a third way —
  besides "Show" and "not mine" — to keep it off your CV and stop flagging it,
  without recording a "not mine" disambiguation claim. The decision is kept in
  your display state, survives re-sync, and is never published.

- **"You may already have this" hint on ORCID-discovered candidates.** A pending
  ORCID-listed work whose DOI/PMID or title matches an entry already shown on
  your CV is flagged inline, so a likely duplicate is obvious before you add it.

- **Notification email for digests (double opt-in).** ORCID sign-in rarely
  provides an email address, so opted-in users often had nowhere to receive
  the re-sync digest. Turning on "Email updates" now reveals an address field:
  the entered address is stored pending and gets a confirmation link (signed,
  expiring token); only a confirmed address is ever used, with the login email
  as fallback. Included in the account data export; the digest run reports
  addressless opt-ins (`noAddress`).

- **Opt-in re-sync digest email.** A new account toggle (default OFF) emails
  you when a scheduled re-sync actually changed your CV — new entries (with up
  to five titles), review candidates, removals — in your CV's own language, at
  most once a month, with a one-click unsubscribe (RFC 8058) in every mail.
  Powered by the per-sync change report below; dormant unless SMTP
  (`EMAIL_SERVER`/`EMAIL_FROM`) is configured. New `digest-cron` compose
  sidecar pings the secret-guarded `/api/internal/digest` daily; the per-user
  monthly cadence lives server-side, so container restarts can't starve it.

- **"What changed in your last sync" report.** Every sync now records what it
  changed — newly-appeared items (with their section), items the sources no
  longer list, and how many arrived as review candidates — plus per-source item
  counts and fetch timings. The editor shows it as a dismissible banner (first
  sync gets a one-line import summary), so a re-sync silently merging three new
  works into a 400-item CV is no longer invisible. Persisted per user
  (`Cv.lastSyncReport`) and returned by `POST /api/cv/sync`.

- **Bulk curation.** Sections with five or more entries get a "Select multiple"
  mode: filter by title/venue text, year range, or review-flagged-only, then
  hide/show, mark "not mine" (eligible entries only, same per-row rule), or
  exclude the whole selection from the current view in one action. Keeps
  curation cost roughly constant in career length for prolific authors.

- **CV health checklist.** A compact "needs your attention" panel above the
  sections lists outstanding review candidates, unresolved duplicate hints,
  ORCID conflicts, and still-visible retracted works — factual counts only, no
  score. Hidden when there is nothing to do.

- **"This is my work" on structured manual entries.** A hand-entered
  publication can now be marked as the account holder's own (choosing which
  typed author is them) — it self-highlights like an imported work and records
  the same user-asserted `matchBasis: "claimed"` as the add-by-DOI flow.

- **Product Hunt launch kit** — a ready-to-use kit for launching SigmaCV on Product
  Hunt (`docs/product-hunt-launch-kit.md`): tagline/description options, topics,
  the maker's first comment, a gallery shot list with branded graphics
  (`docs/images/product-hunt-*`), a launch-day playbook, and a pre-launch checklist.
  Supports the discoverability roadmap (tool directories / listed where LLMs retrieve).

- **Server operations runbook** (`docs/SERVER-RUNBOOK.md`) — copy-paste VPS
  checklist: env audit, backup test-restore, OEP import check, SSH/fail2ban/
  unattended-upgrades hardening, image-refresh cadence, disk/log rotation,
  uptime + error alerting, and GDPR data-subject-request handling.

- **Academic CV examples gallery** (`/examples`) — illustrative example CVs by field and
  career stage (biology, computer science, psychology, economics, chemistry, physics,
  history, public health), for grad-school applicants, PhD students, postdocs and
  faculty. Each shows a **fictional** researcher with fabricated publications (clearly
  labelled an illustrative example), with the author's own name highlighted, and links
  to building your own. English for now.

- **Native head-term landing pages** — dedicated pages that target each market's own
  search term for an academic CV, at a native URL: **CV académique** (`/fr/cv-academique`),
  **wissenschaftlicher Lebenslauf** (`/de/…`), **CV académico** (`/es/…`), **CV accademico**
  (`/it/…`), **currículo acadêmico** (`/pt/…`), **академическое резюме** (`/ru/…`),
  **学术简历** (`/zh/…`), **アカデミックCV** (`/ja/…`) and **학술 CV** (`/ko/…`), each with
  native-first copy and full landing-page structured data. Copy is machine-drafted,
  flagged for native review.

- **Research Resource Identifier (RRID)** — SigmaCV is now registered in the
  [SciCrunch](https://scicrunch.org/) registry as **RRID:SCR_028552**, so papers
  can cite the tool unambiguously. Recorded in `CITATION.cff`, `codemeta.json`
  and the README (badge + "Citing" section).

- **Publish nudge** (10 languages) — a gentle, dismissible prompt in the editor
  invites you to publish a free, shareable public CV page. It appears only while
  your CV is unpublished, never publishes on your behalf (its button just takes
  you to the publish toggle — publishing stays a deliberate choice), and stays
  hidden once you publish or dismiss it.

- **More landing pages for common searches** (10 languages) — a page for turning a
  **Google Scholar** profile into a CV (honest about the open path: Scholar has no
  API, so SigmaCV uses ORCID/OpenAlex), an **ERC CV** page, and an **"import
  publications to your CV"** page — each with the same depth and structured data as
  the other landing pages.

- **Glossary** (`/glossary`) — plain-language "what is X" pages for the key terms
  behind an academic CV (ORCID, OpenAlex, FWCI, the h-index, CSL, the NIH
  biosketch, preprint, DORA, the Leiden Manifesto), each marked up as a schema.org
  `DefinedTerm` with an FAQ and links to related terms, guides and tools — now in
  **all 10 supported languages**, each a crawlable URL with reciprocal hreflang.

- **Persona landing pages** (10 languages) — dedicated pages for specific
  applicants and career stages: a **PhD-application CV** (`/phd-cv`), **postdoc
  CV** (`/postdoc-cv`), **grad-school CV** (`/grad-school-cv`), **faculty/tenure
  CV** (`/faculty-cv`) and **research CV** (`/research-cv`), each speaking to that
  searcher's needs, with the same depth and structured data as the other landing
  pages.

- **Guides** (`/guides`) — a new section of in-depth, free guides on writing,
  formatting and automating an academic CV: how to write one, academic CV vs
  résumé, how to list publications, how long it should be, a CV for grad-school
  applications, using metrics responsibly (DORA / Leiden), and academic CV format
  by country. Each guide is a proper article with a named author, dates, an FAQ,
  and links to related pages, and is included in the sitemap — now in **all 10
  supported languages**, each a crawlable URL with reciprocal hreflang.

- **Localized institution names** — positions and education entries now show the
  institution in the CV's own language when ROR publishes a name for it (e.g.
  「名古屋大学」 on a Japanese CV, "Université de Nagoya" on a French one),
  falling back to ROR's canonical display name otherwise. The choice is made at
  render time, so switching the CV language re-localizes without a re-sync, and
  the ROR record link still wraps the displayed name. A hand-edited line is left
  exactly as the user wrote it. Variants populate on the next re-sync.

- **Wikidata entity link** in the homepage structured data — the
  `Organization` and `SoftwareApplication` JSON-LD now list SigmaCV's Wikidata
  item ([Q140158386](https://www.wikidata.org/wiki/Q140158386)) under `sameAs`, so
  search engines and LLM knowledge graphs resolve the site and its Wikidata record
  as one entity.

- **"Who it's for" section on the homepage** (10 languages) — four audience cards
  (students & grad-school applicants, PhD students & postdocs, faculty &
  principal investigators, and clinicians / librarians / research offices) make it
  immediately clear who SigmaCV serves. Non-English copy is an initial translation
  pending native-speaker review.

- **"Don't have an ORCID iD yet?" helper** on the sign-in card (10 languages) — a
  collapsible explainer for visitors without an ORCID iD (students, early-career
  and lower-income-country researchers): what an ORCID iD is, why it matters (it's
  how SigmaCV reliably finds your work), and a link to register a free iD. Non-English
  copy is an initial translation pending native-speaker review.

- **Richer `SoftwareApplication` structured data** on the homepage — now declares
  the software version, publication date, the ten supported `inLanguage` values,
  and an app `screenshot`, on top of the existing free-offer, licence and feature
  list. (No `aggregateRating` — SigmaCV never asserts ratings it cannot verify.)

- **Deeper SEO landing pages** — the seven landing pages (ORCID-to-CV, NIH
  biosketch, academic CV template, OpenAlex CV, publication list, LaTeX CV, funder
  CV templates) now carry comprehensive, crawlable content in all 10 languages: an
  opening overview, a four-step "how it works" guide, a "why" section, an expanded
  five-question FAQ, and links to related pages. Each page also emits `HowTo`
  structured data (alongside the existing `FAQPage` and `BreadcrumbList`). The
  non-English copy is an initial translation pending native-speaker review.

- **`llms.txt` + `llms-full.txt`** served at the site root — a clean,
  authoritative, extractable description of what SigmaCV is, who it's for, its
  open data sources, export formats and key pages (plus a Q&A reference), so
  assistants like ChatGPT, Claude, Perplexity and Gemini can describe and
  recommend it accurately. No reviews, ratings or testimonials are ever asserted.

- **FAIR Signposting** — public CV pages emit HTTP `Link` headers (`type`,
  `author`, `describedby`, `license`) so machine agents can discover the author
  identifiers, typed machine representations, and reuse license from the headers
  alone.

- **`/principles` page** (10 locales) — a public "Standards & principles we align
  with" page covering the Barcelona Declaration, DORA, CoARA, the Leiden Manifesto,
  the Hong Kong Principles, The Metric Tide, and FAIR / FAIR4RS.

- **Profile-level open-access share** — an opt-in summary of how many of a CV's
  works are open access, alongside the per-work OA badges.

- **NIH iCite Relative Citation Ratio (RCR)** — an opt-in, field-normalized metric
  (biomedical / PMID-keyed), shown with a benchmark and a biomedical caveat.

- **CycloneDX SBOM** generated on release (`npm run sbom`) and attached to GitHub
  releases, plus a **Software Heritage** archival badge — software supply-chain
  transparency.

- **Signed releases** — release artifacts are now cryptographically signed with
  keyless [Sigstore](https://www.sigstore.dev/) signing (no long-lived keys): each
  release ships a SLSA build-provenance attestation and a detached `cosign`
  signature bundle for the SBOM, and release tags are signed. Verification
  instructions are in [`docs/RELEASES.md`](docs/RELEASES.md).

- **Published canonical JSON Schema** at `/schema/cv/v2.json`, derived from the
  source-of-truth Zod schema (`npm run gen:schema`), so other tools can validate and
  adopt the CV format.

- **RO-Crate export** — download a CV as a Research Object Crate (`.crate.zip`): an
  `ro-crate-metadata.json` (JSON-LD) describing the CV, its author (by ORCID) and
  license, bundled with the canonical JSON, CSL-JSON, BibTeX and HTML.

- **Richer public JSON-LD** — a published, indexable CV now exposes its funding
  (`MonetaryGrant` with funder + award id), positions (`Occupation`) and education
  (`EducationalOccupationalCredential`) as structured schema.org entities, not just
  the bare `Person`.

- **Retraction flags** — works recorded as retracted (via Crossref / Retraction
  Watch, by DOI) are shown by default with a prominent "Retracted" badge, and a new
  **"Hide retracted publications"** display toggle lets you exclude them entirely
  (from every output). When shown, the badge always makes the retraction clear.

- **OAI-PMH endpoint** (`/api/oai`) — repositories and aggregators can harvest the
  indexable public CVs as Dublin Core (`oai_dc`) over the standard OAI-PMH 2.0
  protocol (Identify, ListMetadataFormats, ListIdentifiers, ListRecords, GetRecord),
  with `from`/`until` selective harvesting and resumption tokens.

- **OpenSSF Scorecard** workflow (`.github/workflows/scorecard.yml`), **Dependabot**
  automated dependency updates (`.github/dependabot.yml`), and a **CodeQL** static
  analysis workflow (`.github/workflows/codeql.yml`) — software supply-chain +
  SAST security signals, with drafted OpenSSF Best Practices answers in
  `docs/openssf-best-practices.md`.

- **"FAIR for your CV" page** (`/fair`, 10 locales) — a public explainer of the
  machine-readable formats a published CV comes in (canonical JSON + schema,
  CSL-JSON/BibTeX, RO-Crate, documents, JSON-LD, OAI-PMH/Signposting), how to cite
  a CV, how repositories can harvest it, and how to self-host.

- **Transparency page** (`/transparency`, 10 locales) — exactly where each CV
  entry comes from (grouped open sources), how identifier vs. name+org matching
  decides what's included, how a published CV refreshes, what is logged (nothing,
  by default), and the controls you have over your data.

- **Per-metric field-normalisation tooltips** in the editor's metric picker (10
  locales) — hovering a metric explains whether it is field-normalised (FWCI, RCR
  — preferred under DORA / the Leiden Manifesto) or not (h-index, raw counts),
  putting responsible-reading guidance at the point of choice.

### Changed

- **The six field-tuned public-page styles share an atmosphere + floating
  reading-surface model.** Each is an _atmosphere layer_ (background, colour and
  light — the mood) with the text floating on a separate _reading surface_ (an
  opaque page with a soft shadow), so nothing textured or moving is ever behind a
  glyph — they read more easily than a plain page, not less. Each carries its own
  bundled display face and a unique page margin: **Posology** a cool instrument room
  with an engraved dose–response curve margin (Space Grotesk); **Hanko** an ukiyo-e
  ink world whose section headings are brushed in, stroke by stroke, in Japanese,
  with a vertical 履歴書 margin + a vermilion seal (Newsreader); **Pharmacopoeia** an
  amber-lamplit parchment with a botanical-specimen margin and a verdigris accent
  (Fraunces); **Codex** a lamplit reading room with an illuminated gilt-vine margin +
  versal (EB Garamond); **Ledger** a cool blueprint with a ledger-red line-number
  margin, numbered sections and an Abstract (Source Serif 4); **Atelier** a cool
  plaster gallery wall with an engraved brass plate and plate-numbered labels
  (Inter). Motion is one gentle load reveal plus, at most, a faint ambient confined
  to the surround; all of it stops under `prefers-reduced-motion`, and print is a
  clean black-on-white document.

- **Saved versions now remember their section order.** A named preset (your
  "full CV", "grant biosketch", "teaching CV"…) already captured the template,
  styling, metrics and which sections show; it now also captures the _order_ of
  your sections, so different versions can lead with different sections (e.g. a
  teaching version opening with Teaching, a research version opening with
  Publications) off the same underlying data. Existing presets are unaffected —
  applying one saved before this change leaves your current order untouched.

- **Choose your CV font — Source Serif, Inter, or EB Garamond — and it looks
  identical everywhere.** The font picker in the design panel now offers three
  bundled typefaces: Source Serif (a refined contemporary serif, the default),
  Inter (a clean modern sans), and EB Garamond (a classic old-style serif). Each is
  embedded in the document itself, so the typeface and line-breaks are the same in
  the editor preview, the exported PDF, and every visitor's view — instead of each
  device substituting whatever font it happened to have installed (which made the
  preview and the PDF look different). (Fonts ship for Latin scripts; Cyrillic and
  CJK gracefully fall back to a system font per character.)

- **Positions, Education and diplomas now read as two-line records instead of one
  run-on line.** Each entry leads with the role (or, for a degree, the degree and
  field) in a prominent line with the dates aligned to the right edge, over a
  quieter "department · institution" line — so a reader can skim job titles down
  the left and the timeline down the right, the way a strong academic CV reads.
  Sparse entries degrade gracefully (no role → the institution leads; no
  department or no dates → those simply don't appear). The ATS template keeps the
  dates inline (no right-aligned column) for résumé-parser safety, and the
  DOCX / LaTeX / Markdown exports and the Japanese 履歴書 layout are unchanged.

- **The editor preview now matches the PDF exactly (true WYSIWYG).** The live
  preview previously rendered the CV at the width of the editor pane, so on a
  smaller window it wrapped differently from the exported PDF — and on a narrow
  pane it even flipped to the stacked mobile layout. The preview now renders as a
  scaled A4 page, so line breaks, spacing, and layout are identical to what you
  export. The print page box was unified with the on-screen one — the page itself
  adds no margin and each template supplies its own gutter from its box — so the PDF
  matches the preview edge to edge. In particular, full-bleed templates (the
  Sidebar's coloured panel) now reach the top of the page in the PDF exactly as they
  do on screen, instead of sitting below a white strip.

- **Contact details now read as a clean, icon-led list.** Instead of one cramped
  "·"-separated run, each contact item (location, email, phone, website) and each
  profile link sits in a responsive grid — one per line in a narrow header (e.g. the
  sidebar column), about two per line when there's room — each with its leading icon
  (LinkedIn, GitHub, ORCID, etc. auto-detected). The parser-safe ATS template keeps
  its single plain-text line.

- **A label for a profile link is now optional.** Because recognised services
  (GitHub, LinkedIn, ORCID, Google Scholar, …) are detected from the URL and named
  automatically, the link editor now leads with the URL field and treats the label as
  an optional override — when a service is recognised its name shows as the field's
  placeholder, and a short note spells out that you can leave it blank. Any label you
  do set still wins.

- **The "Choose your public-page design" hint no longer overflows the Publish
  popover.** The tip text was shortened (all ten languages) and the button now wraps
  instead of forcing the panel wider (it was running off the side).

- **The CV header now leads with you, not your numbers.** When you turned on
  metrics, charts and the authorship table they stacked directly under your name —
  and on the dark public-page styles the two bright white cards out-shouted your
  name, which made the header hard to read. Now your **summary** sits right under
  your identity and ahead of those cards, and the optional metrics strip moved below
  it, laid out one metric per line — each with its plain-language meaning ("1.0 =
  world average for field & year") and its coverage caveat ("mean over 95 works")
  shown as visible text instead of a hover tooltip, so the context is legible to
  everyone and survives to the printed PDF. The open-access share now reads as a
  clean labelled row ("Open access — 45%") rather than a bare phrase wedged into the
  strip, and the publications-per-year chart and the authorship breakdown sit side by
  side as one group when there's room (stacking on narrow screens and in print). The
  charts were simplified too: the **citations-per-year chart is gone** (on a recent
  window it is depressed by citation lag — the latest years look empty regardless of
  impact — so it misled more than it informed), and the remaining
  **publications-per-year chart now uses a plain linear scale** instead of a
  hard-to-read logarithmic one. Applies to every template and the public page; the
  chart simplification also carries into the DOCX export, the PDF mirrors the live
  page, and the LaTeX year-by-year table (explicit numbers, not bars) is unchanged.

- **The editor's Design controls are reorganised so your two outputs read
  clearly.** The styling that affects everything — fonts, colours, density,
  citation style, metrics — now sits together under **Look & typography**, and
  the two choices that belong to one output each get their own clearly-labelled
  group placed side by side: **Document layout** (the template behind your PDF,
  DOCX, LaTeX and Markdown exports) and **Public page style** (the animated look
  of your shareable page). Everything stays inside the one Design tab — the
  shared settings live in a single place, so your document and your public page
  can't silently fall out of sync. Localized in all ten languages.

- **The Publish control is now a focused on/off decision.** The publish popover
  had grown crowded — toggle, live link, badge + QR embed, and privacy settings
  all stacked together (and ran off the screen). The share/embed tools — your
  public link, the "Living CV" badge, and the QR — now live on their own **Share**
  button that appears in the top bar once your page is live, so the Publish
  popover stays short: just the on/off toggle and the visibility settings (search
  indexing + which contact fields are public). The contact toggles sit in a
  tidier row, and every top-bar menu now scrolls internally instead of overflowing
  the viewport. Localized in all ten languages.

- **Jump straight from Publish to styling your public page.** Once your page is
  live, the Publish menu now has a one-click link that takes you directly to the
  **Public page style** picker in the editor — it switches to the Design view,
  opens that group, and scrolls it into view, so you don't have to hunt for it
  after publishing.

- **"Why SigmaCV" is now a scannable four-up.** The homepage trust section was three
  text-heavy cards (with "no ads" said twice). It's now four compact, icon-led cards
  with minimal copy — **Free · Private · Open source · Responsible** — adding the
  responsible-metrics point (opt-in, DORA-aligned) that sets SigmaCV apart for
  researchers. The detail still lives on the Privacy / Principles / Transparency pages.

- **Publishing is framed as something you'd want, not a disclosure.** The publish
  summary used to lead with what gets _exposed_; it now leads with the benefit — a
  living public page, one link that always re-syncs to your latest work, for your
  email signature / ORCID / website — then keeps the privacy reassurance. And while
  your CV is unpublished, the **Publish** control's dot shows a calm accent pulse
  (reduced-motion-safe) inviting you to share your page; it settles to a steady
  green once you're live.

- **Editor parts reordered to Profile · Design · Content.** The editor's segmented
  control now leads with **Profile** (Design stays in the middle, Content moves to
  the end), and the editor opens on Profile. The rendered CV and every control are
  unchanged — only the order and the default tab.

- **First-run prompts no longer pile up.** A brand-new user could land in the
  editor facing three onboarding prompts at once — the “what changed in your
  sync” banner, the “check these are yours” coachmark, and the “publish your
  page” nudge — all competing for attention. They’re now shown **one at a time**
  in a sensible order (what just synced → review tip → publish), each revealing
  the next only when you dismiss it, so the first run feels calm instead of busy.

- **Your freshly-built CV reads as ready, not as a to-do list.** The first-import
  message used to end with “review the flagged ones below,” which made curation
  feel mandatory. It now says your CV is ready to export or publish and that
  reviewing the flagged entries is _optional_ — because identifier-matched imports
  are already yours; the flags are just the few worth a glance.

- **Editor top bar tidied up.** The toolbar above the editor — which had grown to
  mix the document actions with publish settings and account/GDPR controls — now
  leads with a single primary **Export** control (the format chooser fused to the
  button) and a quiet auto-save indicator. **Publish** settings and the whole
  **account** area (sign out, email-digest preferences, data export, and the
  destructive account deletion) collapse into menus, so the bar stays compact and
  the irreversible "Delete account" is no longer one click away in the chrome. The
  menus are keyboard- and screen-reader-accessible (dialog disclosures, not menus,
  since they contain form fields; reduced-motion respected). Also fixes a
  dark-mode bug where buttons turned white on hover.

- **Editor panel is now subdivided into Content / Design / Profile.** The CV
  editor's left panel — previously one long scroll mixing identity fields,
  styling controls, and content curation — is now split into three labelled
  parts you switch between, with a persistent "needs your attention" strip that
  stays visible above them and jumps you to the flagged item (switching to
  Content first). The Design part groups its settings (Presets, Template,
  Metrics, Display) into collapsible sections so the rarely-touched options stay
  out of the way. Keyboard- and screen-reader-accessible (proper tabs with arrow
  navigation; reduced-motion respected). The rendered CV and every control are
  unchanged — only the panel's layout.

- **Registration is ORCID-only by default again.** Configuring SMTP
  (`EMAIL_SERVER`/`EMAIL_FROM`) no longer auto-enables magic-link email
  sign-in — SMTP alone now powers only the opt-in digest mailer. Email login
  is a separate, explicit `EMAIL_LOGIN_ENABLED="true"` opt-in.

- **Redesigned link-preview (Open Graph) cards.** The social-share images shown
  when a SigmaCV link is pasted into Slack/Teams/X/LinkedIn etc. got a modern
  brand refresh. The site-wide card (all ten locales) now mirrors the homepage
  hero: deep indigo gradient with soft glows, the Σ medallion wordmark, real
  extra-bold typography (Google-font subsets, with a safe fallback), open-data
  source chips, and a CV-document mock featuring the signature identifier-driven
  self-name highlight. Public CV pages (`/p/<slug>`) get a matching light card
  tinted by the CV's accent colour, with an initials avatar (CJK-aware),
  headline/affiliation lines, and a Σ watermark.

- **ORCID work types now refine section placement.** Classification into the
  Preprints section was previously driven only by OpenAlex venue heuristics, which
  treat any repository-deposited or venue-less work as a "preprint" — so
  self-deposited conference posters, lecture/teaching materials, and datasets
  (often on Zenodo) were mis-filed there. The build now reads each work's
  author-asserted ORCID work type (matched by DOI) and uses it to route the work:
  posters, conference abstracts, talks/teaching, datasets, software, and similar
  non-publication outputs go to a new **Other Research Outputs** section instead of
  Preprints (and are dropped if the same DOI is already listed as a Dataset or
  Conference item); a venue-less work ORCID marks as a publication
  (journal article, book chapter, report, …) is rescued into **Publications**; and
  ORCID preprints/working papers stay in Preprints. Works with no ORCID type signal
  are unchanged. Fail-soft: an ORCID hiccup simply leaves the existing routing in
  place.

- **Institution links open the institution's website** — on Positions and
  Education entries the institution name now links to its own homepage when ROR
  records one (from ROR's `links[].website`), instead of the ROR registry page.
  The ROR record stays reachable as the persistent identifier: it is the fallback
  when ROR has no website on file, and the small trailing "ROR" link shown when
  the institution name was edited out of the line.

- Per-work **open-access badges are now opt-in** (default off), consistent with the
  metrics-default-none, DORA-aligned stance.

### Fixed

- **Long DOI/URL links no longer spill out of publication boxes on the public
  page.** On the bordered "panel" public-page styles (e.g. Cyberpunk) and inside
  the sidebar template's narrow column, a long DOI such as
  `https://doi.org/10.1016/j.acvd.2025.06.017` ran past the right edge of its
  entry box on a phone, because a URL is a single unbreakable token. Bibliography
  entries now break such links so they stay inside the box at any width.

- **Editor top bar no longer overlaps the page on a phone.** On a narrow screen
  the top-bar controls wrap onto several rows; the bar was being compressed below
  its content height (it sits in a full-height column), so the trailing controls
  — the "Buy me a coffee" button and the account menu — spilled out and overlapped
  the hint banner beneath it. The bar now keeps its full height and the rest of
  the page sits cleanly below it.

- **Datasets & Software entries now show their authors (and highlight yours).** A
  Zenodo deposit (a dataset or a software release) was listed as just its title,
  publisher, year, type and DOI — with **no authors at all**, so your own name
  never appeared. The creators are now read from DataCite and shown as an
  abbreviated author list (e.g. "Chrétien, B."), and when your ORCID is among them
  your name is highlighted like on any other work. Takes effect on your next re-sync.

- **Your name is now highlighted on ORCID-listed papers OpenAlex split across
  profiles.** OpenAlex sometimes attributes one of your papers to an orphan author
  profile (no ORCID, a different author id) — so even though the paper is yours
  (your ORCID record lists it), nothing on the authorship matched your identifier
  and your name wasn't bold. Ownership is still identifier-driven (your ORCID lists
  the DOI); we now fill in your name from your profile so it highlights across every
  output and the public page. Highlighting is also **case-insensitive** now, so a
  name stored with odd casing (e.g. "ChréTien") still matches. Takes effect on your
  next re-sync.

- **Your name is now highlighted on publications you add by DOI.** When you
  claimed a work whose record didn't carry your ORCID (so you picked yourself
  from the author list), your name wasn't bold/highlighted the way it is on
  auto-synced works — because only your full name was matched, while the citation
  style renders an abbreviated form (e.g. "Chrétien, B."). The claim flow now uses
  the same rich name variants (including your family name) as manual entries, so
  the highlight applies consistently across every export and the public page.

- **A long Positions/Education title no longer pushes its dates onto a separate
  line.** When a role or degree title was long enough to wrap, the date range
  dropped below it onto its own line; now the dates stay pinned to the top-right of
  the first line and the title wraps beneath them — the way a clean academic CV
  reads. (The parser-safe ATS template, with its inline dates, is unchanged.)

- **The research-summary block now has the same gap below it as every other
  section.** When placed in its own labelled block (above or below the sections),
  it sat flush against the next section's heading on templates that tuck their
  first section up (the Sidebar); it now keeps a full section-sized gap.

- **PDF export works again.** A Playwright dependency bump changed the bundled
  Chromium revision without updating the Docker runtime's Playwright base image, so
  the headless browser the PDF renderer launches no longer existed and every PDF
  export failed with "Export failed". The runtime base image is back in lockstep
  with the `playwright` package, and a CI check now fails the build if the two ever
  drift apart again.

- **The research-summary heading now matches your other section titles.** When you
  move the research-summary block to its own section ("top"/"bottom"), its heading is
  now rendered in the exact same font, size, weight, casing, colour and accent
  treatment as your real section titles (Publications, Education, …), on every
  template and every public-page style — instead of a plain mismatched heading.

- **The ORCID iD on your CV header now shows the green ORCID icon.** The dedicated
  "ORCID: …" line in the header gained the official green iD mark, matching the icons
  already shown for your other contact details and profile links. It's decorative
  (screen readers still read the "ORCID" label and the iD) and, like the other icons,
  omitted from the parser-safe ATS template.

- **Profile links are usable again — and the editor fields no longer collapse.** On a
  narrow profile panel the "label" and "URL" inputs in the Links editor shrank to a
  sliver next to the "Remove link" button, making a link effectively impossible to
  type. They now wrap onto their own rows with a sensible width.

- **A LinkedIn (or GitHub/ORCID/…) URL entered in the Website field now shows its
  brand icon and a clean label** (e.g. the LinkedIn mark + "LinkedIn") instead of a
  bare globe and the full URL — matching how profile links are already auto-detected.
  A generic website keeps the globe and its URL text.

- **Switching on open-access badges no longer silently adds a percentage to the top
  of your CV.** The per-publication "OA" badges and the header open-access share are
  now two separate switches, so choosing badges does exactly that — and nothing else.
  Already-published CVs are unaffected: the share keeps showing wherever it did until
  you change the setting. The new control is localized in all ten languages.

- **The chart's year labels now meet the contrast minimum.** The small year labels
  under the publications-per-year chart were a touch too light for WCAG AA; they are
  now darker.

- **The top-bar menus (Publish / Share / Account) now close when you click
  anywhere.** Clicking on the CV preview left a menu stubbornly open, because the
  preview is a self-contained frame whose clicks never reached the page that was
  listening for them — and the preview is the biggest, most natural place to
  click. Now a single invisible layer sits over the preview while a menu is open,
  so clicking it (or anywhere else, or pressing Escape, or the ✕) dismisses the
  menu cleanly. Only one menu is open at a time, switching between them is a
  single click, and the panels collapse toward the button they belong to.

- **Contrast and readability fixes across light, dark and the public-page styles
  (WCAG AA).** In dark mode, links and accent text were too faint to read (and the
  theme-toggle's own active state nearly vanished) — accent colours are now floored
  for dark surfaces, and the soft "hint"/badge callouts read as dark panels instead
  of bright lavender boxes. On the public-page showcase styles, several heading
  chips, section titles and links sat below AA (some white-on-pastel headings were
  nearly unreadable); those are darkened to clear the bar. The travelling Σ mascot
  is now visible on every skin (it was hard to see on the arcade and mesh looks),
  and in-text profile/contact/ID links keep a visible underline on screen and in
  the PDF, so a link is never signalled by colour alone.

- **The public CV reads well on a phone.** The header now stacks so your **name
  leads** instead of being squeezed beside your photo, and the page uses tighter
  margins on small screens. Charts and the publication trend now carry their data
  in text for screen-reader and touch users, the sections sit in a proper `main`
  landmark, and the co-authors block is a real heading.

- **Editor reliability & accessibility.** The "publish your page" prompt's button
  now actually opens the Publish menu and focuses the toggle (it previously did
  nothing); a publish failure shows a visible message rather than silently snapping
  the toggle back; the delete-account dialog can no longer lose keyboard focus mid-
  deletion; and small controls (colour swatches, the delete-preset ×, the theme
  toggle) meet the minimum touch-target size. Localized pages also declare their
  language for assistive tech.

- **Animated public-page styles keep the top of your Publications readable.** On
  the most motion-heavy living-page styles (Prism, Synthwave, Riso, Mesh and the
  others), the scroll “reveal” was applied to each whole section at once. On a tall
  section like Publications that meant its first entries stayed faded, dark or
  blurred while you were already reading them — and on Prism they scrolled under a
  see-through, blurred sticky heading you couldn’t read past, while Riso’s reveal
  scaled the whole block so Education and Publications overlapped. The reveal now
  animates each heading and entry on its own as it scrolls in (the same approach the
  Terminal style already used), so the page is just as lively but the top of every
  section is crisp and readable; Prism’s sticky heading is now opaque. Applies to
  the public page only — exports were never affected.

- **Better text contrast across the animated public-page styles.** A contrast pass
  over all nine styles fixed several spots where small secondary text (the footer
  provenance/licence/“made with” lines) sat below the WCAG AA readability threshold:
  the footer text was darkened on the light styles (Pop, Riso, Mesh) and lightened on
  the dark ones, and the translucent panels were made a little more opaque (Prism,
  Synthwave) — with Aura’s colour glow toned down — so text stays legible where the
  moving background is brightest. The styles look the same; the fine print is just
  easier to read. Public page only.

- **A light accent colour can no longer make your name or headings unreadable.**
  The accent colour picker has a free colour field, so it was possible to choose a
  pale colour (a bright yellow, a light cyan) that rendered the Modern template’s
  name, the Classic/Sidebar section headings, every link, and the Sidebar’s
  white-on-colour panel at far below a readable contrast. The accent is now floored
  to a readable contrast on white before it’s drawn — darkened just enough, keeping
  its hue — so the document stays legible (and prints legibly) whatever colour you
  pick. The six built-in accent swatches are already well above the floor and are
  unchanged.

- **Publication titles no longer show raw formatting tags like `<scp>`.** Some
  journals deposit a title with inline typographic markup — for example Wiley sets
  “VigiBase” in small caps as `<scp>VigiBase</scp>` — and that unsupported tag was
  leaking into the title on your CV (e.g. “…Analysis Using <scp>VigiBase</scp>”).
  Such tags are now removed when your CV is built, while genuine emphasis your
  citation style can render — italics, superscripts, subscripts (`<i>`, `<sup>`,
  `<sub>`) — is preserved. Takes effect on your next re-sync.

- **You can now add dates to a degree that ORCID listed without any.** Education
  entries (and positions) whose source carried no dates used to dead-end on a
  “Re-sync to edit dates” note — but re-syncing never helped when ORCID simply has
  no dates for that degree. The **start/end year** fields are now offered for any
  entry with a known institution, so you can fill a range in directly; an entry with
  no dates yet starts with an editable (not pre-“Ongoing”) end year. The re-sync note
  remains only for older entries that lack the structured institution needed to
  rebuild the line.

- **Your software and datasets no longer land in “Preprints.”** A Zenodo (or other
  repository) deposit — like a software release or a dataset — was being filed
  under Preprints, because OpenAlex tags everything from a repository as a preprint
  and has no “software” type. Such outputs now route to **Datasets & Software**,
  never Preprints — including software with no DataCite record (e.g. a **CRAN R
  package**, whose DOI lives at Crossref), which OpenAlex tags as a dataset and which
  now appears in Datasets & Software as a proper citation rather than in “Other
  Research Outputs.” ORCID-typed datasets and software land there too.
  When the same deposit is already listed in Datasets & Software (matched through
  your ORCID on DataCite), the duplicate OpenAlex copy is now dropped — even when
  Zenodo’s **concept DOI and version DOI differ**, which previously defeated the
  de-duplication and showed the work twice. We also now find your DataCite deposits
  whether your ORCID is recorded in its **bare** (`0000-…`) or full-URL form (Zenodo
  stores the bare form, so these were being missed entirely), and **collapse a
  deposit’s concept and version DOIs into a single entry** instead of listing every
  release. Every Datasets & Software entry now **shows its DOI** — a clickable link
  on the web (and the PDF), and the full `https://doi.org/…` in DOCX, LaTeX and
  Markdown — matching the citation-style entries already in the section.

- **The Role / title field accepts spaces.** Typing a multi-word role such as
  “Group Leader” works again — the field was wiping a trailing space on every
  keystroke, so you could never get past the first word.

- **A failed save or sync now reads as an error, not a success.** The editor’s
  status indicator showed the same neutral/green dot for “Saved.” and for
  “Sync failed.” — so a failure could be mistaken for success at a glance. The
  dot (and text) now turn **red** on failure and stay green on success.

- **A failed first sync no longer looks like “you have no publications.”** When the
  very first import from OpenAlex failed (a network hiccup, OpenAlex briefly down),
  the editor showed the same neutral “No CV yet” empty state as a genuinely empty
  profile, with the real error buried in a status line that vanished on refresh —
  so a brand-new user could think the tool simply found nothing for them. A failed
  sync now shows a distinct, clearly-worded **“We couldn’t reach OpenAlex”** state
  (reassuring them their account is fine) with a **Try again** button, separate from
  the empty state. Localized in all ten languages.

- **Dark-mode contrast in the editor.** A handful of editor controls (the
  save-status pill, source/“you” badges, hover states on icon and “mine”
  buttons, the section-toggle hover, the drag handle, scrollbar thumbs and the
  publish dot) used fixed grey values that didn’t invert in dark mode, so they
  showed light-on-dark — washed out or hard to read. They now use the same
  semantic surface/border/muted tokens as everything else, so they’re correct in
  dark mode and pixel-identical in light mode.

- **The ja-JP grants placeholder suggested a French funder** (ANR JCJC); each
  locale's example now names a familiar national funder (科研費, NSFC, DFG,
  NRF, CNPq, PRIN, AEI, РНФ, NIH; fr-FR keeps ANR).

- **PDF export failed in production** (`{"error":"Failed to generate export."}`)
  — the standalone (Docker) build's file trace dropped
  `playwright-core/browsers.json`, which Playwright loads via a dynamic require
  the tracer can't follow, so the PDF renderer could not even load `playwright`
  at runtime. The file is now pinned into the export route's
  `outputFileTracingIncludes`. Dev servers were unaffected (they resolve from
  the real `node_modules`), which is why the regression only showed up deployed.

- **Research consent re-consent is now enforced** — the consent gate that guards
  ALL research logging (off in production) now requires the user's stored
  `researchConsentVersion` to match the current `RESEARCH_CONSENT_VERSION`, not
  just a `true` flag. Previously, bumping the version (the documented step when
  re-enabling logging under a new IRB protocol) would NOT have forced re-consent:
  a user who agreed under the old terms would have been logged under the new ones.
  Stale consent no longer authorises logging (GDPR/APPI; IRB audit trail).

- **Atomic persistent rate limiter** — the Postgres-backed limiter
  (`RATE_LIMIT_PERSIST=true`) now opens each fixed window with a single atomic
  `INSERT … ON CONFLICT DO UPDATE` instead of a read-then-write. The previous
  read (`findUnique`) then write (`upsert`) had a TOCTOU gap where two concurrent
  first-requests could both observe "no row" and both open the window at count 1,
  letting one extra request past the cap at each window boundary. The in-memory
  limiter (single-instance default) was already race-free.

- **Publication / preprint links are now clickable and open in a new tab** —
  across the live preview, the public page and the PDF. citeproc emitted DOIs and
  URLs as plain text, so a reader couldn't follow a publication to its source; the
  citation engine now renders them as `<a>` links, every link in a rendered CV
  carries `target="_blank" rel="noopener noreferrer"`, and the preview iframe is
  allowed to open those links in a new tab (without re-enabling scripts on the
  sandboxed CV markup). Hand-built links (contact, website, ORCID, ROR, licence)
  open in a new tab too.

- **NIH iCite RCR now actually populates.** The iCite client read the value under
  `relative_citation_ratio`, but a field-filtered iCite response returns it under
  the short alias `rcr`, so the Relative Citation Ratio was never stored and "Mean
  RCR" always read "(no data)". The client now reads `rcr` (with a fallback to the
  long name). After a re-sync, biomedical works with a PMID carry their RCR.

- **The editor's metric picker shows the RCR value when present.** The picker read
  author-level `owner.metrics`, but the field-normalized means (RCR, FWCI mean,
  top-10% share) are recomputed over the curated works at render time and are not
  stored there — so "Mean RCR" read "(no data)" even when the CV rendered a value.
  The picker now derives the same curated figures the CV displays.

- **The "Responsible-metrics preset" now matches its label.** It promised
  "field-normalised indicators only" but selected the (non-normalized, IF-like)
  2-year mean citedness while omitting the field-normalized iCite RCR. It now
  selects exactly the field-normalized indicators (FWCI mean + RCR mean), derived
  from the single source of truth so it can't drift.

### Security

- **Public CV pages gain exactly one, hash-pinned inline script.** They remain
  strictly no-JS by default; the only script ever served is a bare
  `IntersectionObserver` (used by the Hanko brush-kanji headings to draw once on
  enter), permitted by
  an exact `script-src 'sha256-…'` of that script and nothing else — no
  `'unsafe-inline'`. Any injected or modified script has a different hash and stays
  blocked. The directive is emitted (in both the `<meta>` and HTTP-header CSP) only on
  pages that actually carry the trusted script, so every other style is still fully
  no-JS. A test re-derives the hash so the script can't drift from its CSP entry.

- **Credentials pasted into a profile link or website no longer leak into your CV.**
  If a URL with embedded `user:password@` userinfo was entered for your website or a
  profile link, that credential could show up in the visible contact line and in the
  plain Markdown / LaTeX / DOCX exports. The userinfo is now stripped from the
  displayed URL everywhere (the clickable link was already protected).

- **Defense-in-depth hardening on the public-page error responses.** A three-
  reviewer security pass found no exploitable issues, and closed a few hardening
  gaps: the styled 404 / 429 notice pages now carry the live page's anti-framing
  headers (`X-Frame-Options: DENY` + `frame-ancestors 'none'`); the OG-card 404
  picks up the `noindex` / `no-store` / `nosniff` / `no-referrer` headers it was
  missing; and the notice helper escapes its text for defense in depth.

- **Public `.json` data minimization** — the machine-readable public CV download
  (`/p/<slug>.json`) no longer carries fields it had no reason to expose: the
  embedded profile photo (a ~1 MB base64 headshot, dropped from the machine file
  even though the HTML page may still render it) and the resolved custom CSL XML
  blob are stripped; and the internal disambiguation/research signals on each
  work (`reviewFlag`, `duplicateOf`, `matchBasis`, `claimed`) plus the owner's
  `dismissedDuplicates` curation bookkeeping are stripped at the single public
  projection gate — these advisory hints (e.g. "this attribution is doubtful")
  were never on the rendered page and must not leak into a downloadable file.

- **DBLP PID allow-list** — the DBLP person id resolved from a SPARQL response is
  now shape-validated (`[A-Za-z0-9/_-]`, no `..`) before it is interpolated into
  the profile-fetch URL, so a malformed/hostile value can't add a query, fragment,
  or traversal segment that re-points the outbound request (defense-in-depth).

- **HSTS at the edge** — Caddy now sends `Strict-Transport-Security` on every
  response. The header was previously configured in `next.config.ts` but never
  emitted in the Docker deployment (its `AUTH_URL` condition is evaluated at
  build time, when the variable isn't set), so production served without HSTS.

- **No default Plausible DB password** — the optional analytics profile no
  longer falls back to `postgres` when `PLAUSIBLE_DB_PASSWORD` is unset; it now
  fails closed (Postgres refuses a blank password).

- **`nofollow ugc` on user-typed CV links** — the free-text website and profile
  links on a published CV no longer pass link equity (spam-CV SEO hardening);
  identifier-derived links (DOI, ORCID, ROR) are unchanged.

## [0.1.0] - 2026-06-08

Initial public release of SigmaCV — open infrastructure for responsible research
assessment that auto-generates academic CVs from open research data.

### Added

- CV auto-built from OpenAlex and ORCID (with Crossref, DataCite, ROR, Open Editors
  Plus and other open sources), assembled into a single canonical object.
- Identifier-driven self-name highlighting (matched by ORCID / OpenAlex ID, never by
  name string).
- Renderers for HTML, PDF, DOCX, LaTeX, Markdown, BibTeX, CSL-JSON, JSON Résumé, the
  NIH biosketch, and ERC / MSCA / NSF / JSPS grant CVs — all from one canonical source
  so citations are identical everywhere.
- Curation UI (remove "not mine", reorder, show / hide, rename), a 58-model CV-model
  catalog, and a living public page that re-syncs.
- FAIR public surface: schema.org JSON-LD, content negotiation (CSL-JSON / BibTeX),
  sitemap with hreflang, and opt-in field-normalized metrics (DORA-aligned).
- Privacy by design: per-field publish consent, data export, and account deletion
  (GDPR / Japan APPI); 10 UI locales; self-hostable via Docker Compose.

[Unreleased]: https://github.com/BasileChretien/sigmacv/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/BasileChretien/sigmacv/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/BasileChretien/sigmacv/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/BasileChretien/sigmacv/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/BasileChretien/sigmacv/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/BasileChretien/sigmacv/releases/tag/v0.1.0
