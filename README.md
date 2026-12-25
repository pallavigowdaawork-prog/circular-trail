# circular-trail

Follows RBI and SEBI circulars and shows how each one changes earlier ones, with the sentence that says so. This is not legal advice: statuses and links are "according to the circulars tracked here", were extracted by rules (nothing was checked by a human), and can be wrong or incomplete. Check the quoted sentence and the official source.

**Live copy: <https://pallavigowdaawork-prog.github.io/circular-trail/>.** It is a snapshot: pages fetched 22 Dec 2026, read with the rules of 24 Dec 2026, and not updated since, so a circular repealed later still shows "no repeal found". It searches titles and reference numbers only, and has no full texts and no RSS feed. `npm run export` makes it from the database, as plain files in `site/` for GitHub Pages.

> **Status, 24 Dec 2026.** Checked by AI agents; no person has checked it. A test by a second agent found 10 false "repealed", all from list rows naming only a part of a circular; they and others like them now show as changed in part. All 121 repeal links read from running text were read. 30 random repeals from annexed lists were compared with their documents' words before these last changes, not after. Other false repeals may remain. "No repeal found" is weaker still: on an earlier, much smaller database 3 of 20 sampled were in fact repealed, wholly or in part, and that check has not been repeated.

## Run it

Needs Node 24 or newer (developed on Node 26) and network access for the first update.

    npm install
    npm run update    # fetch and extract; the first run takes a few minutes
    npm start         # builds the web app, serves http://127.0.0.1:8104
    npm test          # no network
    npm run audit     # checks the database against its stored texts; also run after every update
    npm run mcp       # MCP server on stdio: tools search_circulars, get_trail

An update reads the latest 120 RBI notifications (`--rbi 1600` for more), SEBI's listings and sitemap, and the circulars those link to, and keeps what earlier updates added. `npm run update -- --reparse` re-reads the cached pages in `.cache/` after a rule change. A site that refuses a request is left alone; RBI's PDF host answers with a bot check, so nothing is read from it.

The database built from pages fetched on 22 Dec 2026, read with the rules of 24 Dec, has 2,158 circulars read with their text (1,592 RBI, 566 SEBI), 49 whose text could not be read, and 3,853 known only by name. 2,715 entries show as repealed, 724 as possibly affected, 285 as changed only in part and 2,336 as "no repeal found" (693 of those known only by name). 1,625 of the 2,336 are also marked "not certain".

## What you get

- A page per circular: what changed it and what it changed, in date order, each with the quoted sentence, the effective date as the text states it and a link to the official page.
- A status: "no repeal found", "no repeal found, not certain", "repealed in part", "repealed from 1 Apr 2027", "rescinded in part", "possibly affected, read the sentence", "amended 2 times" and the like. Never "in force".
- Search with regulator and status filters, an RSS feed of new changes at `/feed.xml`, and the same data through MCP.
- Unofficial: no emblem or logo, and "official" links point only to rbi.org.in and sebi.gov.in.

## How it works

It reads the RBI notifications and the SEBI pages and PDFs, one request a second; scanned pages are read by OCR, offline. Rules split the text into sentences, find the circulars named, decide what each sentence does and read annexed lists row by row. What a sentence or row read by OCR says is never more than "possibly affected": OCR text never proves a repeal. The same is true of a list that could be one of several, of a table that also names what superseded each circular, and of a footnote that only reports a removal. "Clause 5 of X", and a list row naming only paragraphs or one kind of bank, is a change in part. RBI's list of 9,445 withdrawn circulars (28 Nov 2025) and some others could not be read: an older RBI circular with no repeal found says so, with the link, on its page, in search and through MCP. A circular pointing to a list that could not be read says so on its page. A number carried by two circulars read here is treated as neither one's. Faults in a regulator's own page are listed, with the reason, in `audit.ts`.

## The audit

It fails on an empty or much smaller database (a tenth below the last run that passed); a circular read here whose date, title or link is not its own; a quote that is not in its source; a repeal or list link whose words do not name the circular; a whole repeal on words that say "in part" or name a part; an effective date the quote does not give; a list with no row read and no mark saying so; two numbers in one entry, or one number in two.

It cannot catch a repeal never extracted, wording it does not look for, losses under a tenth, who did the repealing, a reference or unclear link turned into a repeal, the title of a circular known only by name, a missing date, a wrong join that leaves no second number, or a wrong target that the same row also names. In a link to an official page only the id is checked, not the site. Passing does not prove the data right.

## Known limits

- Coverage is partial: what SEBI's listings and sitemap and the RBI ids asked for reach. SEBI's paging request answered "Unauthorized Request Blocked" and is not used. Most entries known only by name are old circulars that lists and footnotes cite.
- "No repeal found" means only that none was found. A text may repeal the circular and still be missed: in a list that could not be read, in a jumbled table, in a footnote worded another way, or under a number spelled differently ("DF3" for "DOF3", "MD" for "IMD").
- One circular can have two entries, where documents spell its department differently, leave the office out of an old number, or cite a master circular by title only. So an old circular can show "rescinded in part" on one entry and "repealed" on another. Two circulars that one list gives the same number become one entry, marked "read the sentence" where the list treats them differently.
- "HO/38/30/12(3)" and "1(23)", and "1-2/2015" and "12/2015", would read as one number (none occurs today).
- In multi-column tables, entries without a readable number are missing and the rest may be only "possibly affected". In a master circular's list, rows not newly rescinded are "said to be rescinded earlier", not checked against the earlier circular.
- Pages with no date and PDFs whose text comes out as noise are not read. Short names such as "the aforesaid circular" resolve only when one circular fits.
- Not legal advice. Read the quoted sentence and the official page.
