# circular-trail

Follows RBI and SEBI circulars and shows how each one changes earlier ones, with the sentence that says so. This is not legal advice: statuses and links are "according to the circulars tracked here", were extracted by rules (nothing was checked by a human), and can be wrong or incomplete. Check the quoted sentence and the official source.

> **Status, 22 Dec 2026.** An AI agent checked every joined entry and 60 random circulars against the official texts, before the latest small changes: no circular was wrongly shown as repealed. "No repeal found" is less reliable: 3 of the 20 sampled were in fact repealed, wholly or in part, or said to be. A search through all 405 such entries found about 20 wrong, and there may be more; 5 of those are now corrected. No person has checked it.

## Run it

Needs Node 24 or newer (developed on Node 26) and network access for the first update.

    npm install
    npm run update    # fetch and extract; the first run takes a few minutes
    npm start         # builds the web app, serves http://127.0.0.1:8104
    npm test          # no network
    npm run audit     # checks the database against its stored texts; also run after every update
    npm run mcp       # MCP server on stdio: tools search_circulars, get_trail

An update reads the latest 120 RBI notifications and the newest 50 or so SEBI circulars and master circulars, and keeps what earlier updates added. `npm run update -- --reparse` re-reads the cached pages in `.cache/` after a rule change.

## What you get

- A page per circular: what changed it and what it changed, in date order, each with the quoted sentence, the effective date as the text states it and a link to the official page.
- A status: "no repeal found", "repealed from 1 Apr 2027", "rescinded in part", "possibly affected, read the sentence", "amended 2 times" and the like. Never "in force".
- Search with regulator and status filters, an RSS feed of new changes at `/feed.xml`, and the same data through MCP.
- Unofficial: no emblem or logo, and "official" links point only to rbi.org.in and sebi.gov.in.

## How it works

It reads the RBI notifications feed and pages and the SEBI listings and PDFs, one request a second. Rules split the text into sentences, find the circulars named, decide what each sentence does and read annexed lists row by row. If it is not clear which list a sentence means, its rows are "possibly affected", never "repealed", and so is a circular that a footnote only reports as removed. Two numbers are one circular only if department, serial and year agree once spelling differences are set aside (`number.ts`). A master circular cited by title and date is joined to a number only when the words around that number name the same subject. `identity.ts` also joins a title and date to a circular read here when most title words match, and ignores the year when comparing SEBI "/I/" numbers.

## The audit

It fails on an empty or much smaller database (a tenth below the last run that passed); a circular read here whose date, title or link is not its own; a quote that is not in its source; a repeal or list link whose words do not name the circular; a whole repeal on words that say "in part"; an effective date the quote does not give; a list with no row read; two numbers in one entry, or one number in two.

It cannot catch a repeal never extracted, wording it does not look for, losses under a tenth, who did the repealing, a reference or unclear link turned into a repeal, the title of a circular known only by name, a missing date, a wrong join that leaves no second number, or a wrong target that the same row also names. In a link to an official page only the id is checked, not the site. Passing does not prove the data right.

## Known limits

- Coverage is small. SEBI's paging request answered "Unauthorized Request Blocked", so only the first listing pages are read. Circulars known only by name have no text here.
- "No repeal found" means only that none was found. The three wrong ones in the sample are each one number written two ways, which is not joined: "DF3" for "DOF3", "MD" for "IMD", and the same number under "MFD" and "IMD". A tracked text may repeal the circular and still be missed: in a jumbled table, inside a footnote worded another way (sebi:89245, "superceded ... 2016/58", is listed only as a reference), or under an unusual number.
- One circular can have two entries, where documents spell its department differently, leave the office out of an old number, or cite a master circular by title only. So an old circular can show "rescinded in part" on one entry and "repealed" on another.
- "HO/38/30/12(3)" and "1(23)", and "1-2/2015" and "12/2015", would read as one number (none occurs today).
- sebi:94623's two FMC annexures are multi-column tables: entries without a readable number are missing, the rest are only "possibly affected". In a master circular's list, rows not newly rescinded are "said to be rescinded earlier", not checked against the earlier circular.
- rbi:13794 is a PDF with no readable text. Tables and images are not read. Short names such as "the aforesaid circular" resolve only when one circular fits.
- Not legal advice. Read the quoted sentence and the official page.
