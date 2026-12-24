// One table of sentences and what extraction must make of them. To add a case, add a line and run `npm test`:
// the failing example is named in the output. `expect` lists the typed links (never "refers to") as
// "<type> <target> <date or note>", where the date is "-" when the text states none.
//   A, B: tracked-style directions (101, 102); C: an old circular (103); Z: a new circular (104).

const page = (id: number) => `https://www.rbi.org.in/scripts/NotificationUser.aspx?Id=${id}&Mode=0`
export const L = (id: number, label: string): string => `\uE000${page(id)}\uE001${label}\uE002`
const A = L(101, 'Reserve Bank of India (Alpha) Directions, 2025')
const B = L(102, 'Reserve Bank of India (Beta) Directions, 2024')
const C = L(103, 'Circular DOR.No.5/01.01.001/2020-21 dated June 1, 2020')
const Z = L(104, 'Reserve Bank of India (Zeta) Directions, 2026')
// a line of a contents page: a link to a place further down the same document
const anchor = (name: string): string => `\uE000#AN\uE001${name}\uE002`
const AMENDMENT = L(105, 'Reserve Bank of India (Alpha) Amendment Directions, 2026')

export interface Example { name: string; text: string; expect: string[]; date?: string; kind?: string }

const IMMEDIATE = 'with immediate effect'
const SEVERAL = 'several dates, read the sentence'

export const SENTENCES: Example[] = [
  // plain statements
  { name: 'future repeal keeps its date', text: `${A} shall stand repealed with effect from April 1, 2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'cease to be in force', text: `${A} shall cease to be in force from April 1, 2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'hereby withdrawn', text: `${C} is hereby withdrawn.`, expect: ['repeals 103 -'] },
  { name: 'being withdrawn, immediate effect', text: `${C} is being withdrawn with immediate effect.`, expect: [`repeals 103 ${IMMEDIATE}`] },
  { name: 'shall be repealed', text: `${C} shall be repealed with effect from April 1, 2027.`, expect: ['repeals 103 2027-04-01'] },
  { name: 'cancelled, in a relative clause', text: `These Directions are issued in lieu of ${C}, which stands cancelled.`, expect: ['repeals 103 -'] },
  { name: 'without prejudice is not a negation', text: `Without prejudice to ${B}, ${A} shall stand repealed.`, expect: ['repeals 101 -'] },
  { name: 'no longer relevant is not a negation', text: `${C}, which is no longer relevant, stands withdrawn.`, expect: ['repeals 103 -'] },
  { name: 'superseded by a newer circular', text: `${A} stands superseded by ${Z} with effect from April 1, 2027.`, expect: ['supersedes 101 2027-04-01'] },
  { name: 'supersession of earlier instructions, including one', text: `This circular is issued in supersession of all earlier instructions, including ${C}.`, expect: ['supersedes 103 -'] },
  { name: 'repeal of an amendment, not of what it amended', text: `The ${AMENDMENT}, which amended ${A}, stand repealed.`, expect: ['repeals 105 -'] },
  { name: 'which supersedes the master circular', text: 'The provisions have been incorporated in this Master Circular, which supersedes the Master Circular for AIFs dated May 07, 2024.', expect: ['supersedes name:aifs|2024-05-07 -'] },
  { name: 'master circular title with commas', text: 'This Master Circular supersedes the Master Circular for Foreign Portfolio Investors, Designated Depository Participants and Eligible Foreign Investors dated May 30, 2024.', expect: ['supersedes name:foreign portfolio investors designated depository participants and eligible foreign investors|2024-05-30 -'] },
  { name: 'old repeal restated in the past tense', text: `${C} stood repealed on March 31, 2020.`, expect: [] },
  { name: 'repealed by another, in the past', text: `${B} had repealed ${C} with effect from January 1, 2025.`, expect: [] },
  { name: 'a statute is not a circular', text: `The Act repeals the Securities Contracts Act, 1956; banks may refer to ${A} for the transition.`, expect: [] },
  { name: 'supersession of everything, nothing named', text: `In supersession of all earlier instructions, banks shall be guided by ${A} for exposure.`, expect: [] },
  { name: 'the old circular is not the object of a stale repeal', text: `The Reserve Bank hereby repeals ${A}.\nBanks keep records for five years.\nIn the format, Table 3 shall be replaced with the format prescribed in ${Z}.`, expect: ['repeals 101 -'] },
  // not plain statements: unclear
  { name: 'negated', text: `${A} shall not stand repealed by reason of the issue of these Directions.`, expect: ['unclear 101 -'] },
  { name: 'nothing supersedes', text: `Nothing in this circular supersedes ${A}.`, expect: ['unclear 101 -'] },
  { name: 'negation far from the verb', text: `It is clarified that these Directions do not, whether expressly or by necessary implication and irrespective of anything to the contrary in any other instructions issued by the Reserve Bank from time to time, repeal ${A}.`, expect: ['unclear 101 -'] },
  { name: 'only if', text: `${A} shall stand repealed only if the bank opts for the revised framework under paragraph 7.`, expect: ['unclear 101 -'] },
  { name: 'save for a chapter', text: `With the issue of these Directions, ${A}, save for Chapter IV thereof, shall stand repealed with effect from April 1, 2027.`, expect: ['unclear 101 -'] },
  { name: 'except', text: `${A} shall stand repealed except the provisions on exposure.`, expect: ['unclear 101 -'] },
  { name: 'proposed', text: `It is proposed to repeal ${A} after examining the comments received from stakeholders.`, expect: ['unclear 101 -'] },
  { name: 'draft', text: `The draft Directions, if finalised, would supersede ${A}.`, expect: ['unclear 101 -'] },
  { name: 'deferred', text: `The repeal of ${A}, which was to take effect from April 1, 2026, is deferred to April 1, 2027.`, expect: ['unclear 101 -'] },
  { name: 'a withdrawal that is itself withdrawn', text: `The withdrawal of ${C} is hereby rescinded and the said circular shall continue to be in force.`, expect: ['unclear 103 -'] },
  { name: 'notwithstanding the repeal', text: `Notwithstanding the repeal of ${A}, actions taken under it shall continue to be valid.`, expect: ['unclear 101 -'] },
  { name: 'no longer superseded', text: `${C} is no longer superseded.`, expect: ['unclear 103 -'] },
  { name: 'whichever is earlier', text: `${A} shall stand repealed from the date of implementation by the bank or April 1, 2027, whichever is earlier.`, expect: ['unclear 101 -'] },
  // whole or part
  { name: 'for some intermediaries only', text: `With respect to stock brokers/clearing members, depository participants and RTAs, this circular shall supersede ${C}.`, expect: ['amends 103 -'] },
  { name: 'the above-mentioned circulars, named together', text: `In terms of ${C} and ${Z}, banks may release exchange on a simple letter.\nConsequently, the above-mentioned circulars stand withdrawn with immediate effect.`, expect: [`repeals 103 ${IMMEDIATE}`, `repeals 104 ${IMMEDIATE}`] },
  { name: 'those mentioned in a paragraph', text: `3. This circular consolidates ${C}, which the exchanges follow today.\n4. The exchanges shall report every complaint.\n15. The circulars mentioned in para 3 of this circular stand rescinded.`, expect: ['repeals 103 -'] },
  { name: 'the above-mentioned provision is a part', text: `${C} had prescribed an eligibility rule for the futures.\nIt has been decided that the abovementioned provision stands repealed.`, expect: ['amends 103 -'] },
  { name: 'repealed except for an existing applicant', text: `${C} is hereby repealed except only in relation to an existing applicant whose decision is pending.`, expect: ['amends 103 -'] },
  { name: 'repealed as applicable to some', text: `Agency banks (ABs) handle government business.\nThe instructions in ${C}, as applicable to ABs, stand repealed.`, expect: ['amends 103 -'] },
  { name: 'decided to withdraw', text: `On review, it has been decided to withdraw ${C} with immediate effect.`, expect: [`repeals 103 ${IMMEDIATE}`] },
  { name: 'in supersession of one, after naming another', text: `These Directions are read with ${A}, and are issued in supersession of ${C}.`, expect: ['supersedes 103 -'] },
  { name: 'from close of business today', text: `${C} is withdrawn with effect from close of business today.`, expect: ['repeals 103 2026-12-10'] },
  { name: 'the date is in the next sentence', text: `This circular shall supersede ${C} with effect from the date of applicability of this circular.\nThe provisions of this circular shall be applicable with effect from December 01, 2027.`, expect: ['supersedes 103 2027-12-01'] },
  { name: 'a paragraph with its own start', text: `This circular supersedes ${C}.\nThis circular shall come into force with effect from April 01, 2027.\nThe provisions under Paragraph 15.20 shall come into force with effect from April 30, 2027.`, expect: ['supersedes 103 2027-04-01'] },
  { name: 'a chapter only', text: `Chapter IV of ${A} stands withdrawn.`, expect: ['amends 101 -'] },
  { name: 'a section deleted', text: `Section C of Chapter IV of ${A} (paragraph 37) stands deleted.`, expect: ['amends 101 -'] },
  { name: 'to such extent', text: `The provisions of ${C} shall stand superseded, to such extent.`, expect: ['amends 103 -'] },
  { name: 'words replaced in a paragraph', text: `The words "commercial bank" in paragraph 4 of ${A} shall be replaced with the words "regulated entity".`, expect: ['amends 101 -'] },
  { name: 'stands revised', text: `${C} stands revised as under:`, expect: ['amends 103 -'] },
  { name: 'are modified as under', text: `Paragraphs 5 and 6 of ${C} are modified as under:`, expect: ['amends 103 -'] },
  { name: 'partial repeal with a date', text: `Upon coming into effect of these Directions on April 01, 2027, para 85(3) of ${A} shall stand repealed.`, expect: ['amends 101 2027-04-01'] },
  { name: 'repeal and amend in one sentence', text: `${A} stands repealed and ${B} stands amended to the extent indicated in the Annex, with effect from April 1, 2027.`, expect: ['repeals 101 2027-04-01', 'amends 102 2027-04-01'] },
  { name: 'the aforesaid circular is the one circular named before it', expect: ['amends 101 -'],
    text: `In terms of ${A}, banks may take part as before.\nParagraph 4.2 of the aforesaid circular stand revised as under:` },
  { name: 'a short name given after "as amended from time to time"', expect: ['amends name:fpis|2024-05-30 -'],
    text: 'Para 5 of the Master Circular for FPIs dated May 30, 2024, as amended from time to time (“Master Circular”), '
      + 'provides for KYC.\nThe Master Circular shall stand modified as under:' },
  { name: 'footnote digit stuck to a year', text: 'The Master Circular for Stock Exchanges and Clearing Corporations dated December 30, 20245, shall stand modified as under:', expect: ['amends name:stock exchanges and clearing corporations|2024-12-30 -'] },
  { name: 'replaced with the new circular', text: `${A} shall be replaced with ${Z} with effect from April 1, 2027.`, expect: ['supersedes 101 2027-04-01'] },
  { name: 'repealed only as it applies to one kind of bank', text: `${C}, as applicable to agency banks, stands repealed.`, expect: ['amends 103 -'] },
  // a list is looked for only where the sentence is about circulars
  { name: 'a cancelled licence is not a repeal of a list', text: `An institution whose licence has been cancelled shall report as under (see ${B}).`, expect: [] },
  // only the words right before each number say whether a part of it is meant
  { name: 'clauses of two circulars, stepping over "SEBI circular no."', text: `Clause 2 & 3 of SEBI circular no. ${C} on functions of the committee, and Clause no. 2 (B) of SEBI circular no. ${B}, stands rescinded.`, expect: ['amends 103 -', 'amends 102 -'] },
  { name: 'one clause covering two numbers', text: `Clause 3 of SEBI circular no. ${C} and ${B} stands rescinded.`, expect: ['amends 103 -', 'amends 102 -'] },
  { name: 'a regulation cited before two whole circulars', text: `As stated in Regulation 52 (1) of SECC Regulations, 2018, SEBI circular no. ${C} and circular no. ${B} stand repealed with the issuance of this circular.`, expect: ['repeals 103 -', 'repeals 102 -'] },
  { name: 'one whole, one clause only', text: `SEBI Circular No ${C} and Clause 1(a) of SEBI Circular no. ${B} shall stand repealed.`, expect: ['repeals 103 -', 'amends 102 -'] },
  { name: 'a format inside a circular', text: `Formats placed at Annexure 1 of this Circular shall replace format at Section E Performance Data in Annexure-A of SEBI Circular no. ${C}.`, expect: ['amends 103 -'] },
  { name: 'one rescinded, a clause of another amended', text: `With the issuance of this circular, SEBI Circular No. ${C} stands rescinded and Clause 29 of ${B} stands amended as per this circular.`, expect: ['repeals 103 -', 'amends 102 -'] },
  { name: 'what is amended is not also withdrawn', text: `It has been decided to amend the directions under para 2 (ii) of the aforementioned ${C}, as residents may also open an account and the condition of repatriating idle funds is withdrawn with immediate effect.`, expect: [`amends 103 ${IMMEDIATE}`] },
  { name: 'corresponding provisions only', text: `The corresponding provisions in the ${A} shall stand repealed.`, expect: ['amends 101 -'] },
  { name: 'the provisions of a circular are the circular', text: `The provisions of the circular ref. no. ${C} shall stand superseded;`, expect: ['supersedes 103 -'] },
  { name: 'a section of an Act before the supersession', text: `In exercise of the powers conferred under section 45W of the Reserve Bank of India Act, 1934 and in supersession of ${C}, the Reserve Bank hereby issues these Directions.`, expect: ['supersedes 103 -'] },
  { name: 'the application date before a whole circular', text: `The provisions of this Circular shall apply to all applications for change in control of Portfolio Manager and Circular No. ${C} shall stand superseded.`, expect: ['supersedes 103 -'] },
  { name: 'a merger and repeal that is only reported', text: `The Regulations were notified, pursuant to merger and repeal of the ${B}.`, expect: ['unclear 102 -'] },
  { name: 'a two-column table heading repeals neither column', text: `b) ${C} dated SrNo Subject FMC Circular being repealed SEBI circulars being made applicable ${B} dated May 20, 2013`, expect: [] },
  // the 124 rows once "rescinded in part" and now "repealed" (sebi:73795, sebi:71271) are right: the sentence
  // itself says the circulars listed in the Appendix "shall stand rescinded", with no "to the extent"
  // dates
  { name: 'from', text: `${A} shall stand repealed from April 1, 2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'on', text: `${A} shall stand repealed on April 1, 2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'w.e.f.', text: `${A} shall stand repealed w.e.f. 01.04.2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: '1st day of April', text: `${A} stands repealed with effect from the 1st day of April, 2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'on and from, first', text: `On and from April 1, 2027, ${A} shall stand repealed.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'with effect from, first', text: `With effect from April 1, 2027, ${A} shall stand repealed.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'quarter ending', text: `${A} shall stand repealed with effect from the quarter ending June 30, 2027.`, expect: ['repeals 101 2027-06-30'] },
  { name: 'day-month-year words', text: `${A} shall stand repealed with effect from 31 January 2027.`, expect: ['repeals 101 2027-01-31'] },
  { name: 'six months from the date of issue', text: `${A} shall stand repealed six months from the date of issue of this circular.`, expect: ['repeals 101 2027-06-10'] },
  { name: 'month arithmetic stays in the month', text: `${C} stands repealed three months from the date of issue.`, date: '2026-11-30', expect: ['repeals 103 2027-02-28'] },
  { name: 'respectively', text: `${A} and ${B} shall stand repealed with effect from April 1, 2027 and July 1, 2027, respectively.`, expect: ['repeals 101 2027-04-01', 'repeals 102 2027-07-01'] },
  { name: 'two clauses, two dates', text: `${A} shall stand repealed with effect from April 1, 2027 and ${B} shall stand repealed with effect from July 1, 2027.`, expect: ['repeals 101 2027-04-01', 'repeals 102 2027-07-01'] },
  { name: 'two dates, one verb', text: `${A} and ${B} shall stand repealed with effect from April 1, 2027 for large firms and April 1, 2028 for small firms.`, expect: [`repeals 101 ${SEVERAL}`, `repeals 102 ${SEVERAL}`] },
  { name: 'a date that is not the start', text: `${A} (issued on November 28, 2025) shall stand repealed.`, expect: ['repeals 101 -'] },
  { name: 'date inside quoted replacement text is ignored', text: `These Directions amend ${A}.\nThe words "with effect from June 17, 2026" shall be substituted with "with effect from August 31, 2026".\nThese Directions shall come into force with immediate effect.`, expect: [`amends 101 ${IMMEDIATE}`] },
  { name: 'the circular states its own start once', text: `${A} shall stand repealed.\nThe provisions shall come into force from April 1, 2027.`, expect: ['repeals 101 2027-04-01'] },
  { name: 'two starts stated: no date', text: `${A} shall stand repealed.\nParagraphs 5 to 7 of these Directions shall come into effect from April 1, 2028.\nThe remaining provisions of these Directions shall come into force with immediate effect.`, expect: ['repeals 101 -'] },
]

const heading = 'Annex\nList of circulars withdrawn\nS No\nDate\nReference\nSubject'
const SEBI_REF = 'SEBI/HO/DDHS/DDHS-POD3/P/CIR/2024/47'

export const LISTS: Example[] = [
  { name: 'a paragraph numbered in roman', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} Paragraph II of circular on Income Recognition\n` },
  { name: 'repealed for one kind of bank only', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} (Repealed for UCBs only) 06-07-2018 Prudential Norms\n` },
  { name: 'items in the annex to a circular', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} S.No. 5, 6 and 7 on Nomination facilities in Annexure to the circular on Customer Service\n` },
  { name: 'a list headed "repealed by these Directions" is repealed now', expect: ['repeals 201 -'],
    text: `The circulars mentioned in Annex III stand repealed.\nAnnex III\nList of Circulars repealed by these Directions\n1. ${L(201, 'UBD.No.PCB.56/09.80.00/95-96')}\n` },
  { name: 'a sentence that says where the list of repealed circulars is, for one kind of bank', expect: ['amends 201 -'],
    text: `The list of circulars repealed with respect to the provisions relating to commercial banks is given in Appendix.\nAppendix\nList of circulars\n1. ${L(201, 'DOR.MRG.REC.No.1/21.04.048/2024-25')}\n` },
  { name: 'a paragraph in the last column', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} Master Direction (Scale Based Regulation) Directions, 2023 (as amended from time to time) Paragraph 45.7.4\n` },
  { name: 'a paragraph in brackets', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} [paragraph 17, paragraph 3 of Annex III only] 19.10.2023 Master Direction\n` },
  { name: 'one number in two rows, only paragraphs of it in the second', expect: ['amends 201 -', 'unclear 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DBOD.No.PSBD.BC.99/16.13.100/2004-05')} June 25, 2005 Rights Issue by Private Sector Banks\n`
      + `2. ${L(201, 'DBOD.No.PSBD.BC.99/16.13.100/2004-05')} February 28, 2005 Ownership and Governance – The following paragraphs are repealed: 1(iii), (iv), 2\n` },
  { name: 'only a provision of a paragraph', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} [only first provision of paragraph 8.3.2.b] 17.02.2021 Master Direction\n` },
  { name: 'a paragraph and a table', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} Paragraph 9 on Capital charge for Operational Risk and Table- DF-8 on Operational Risk\n` },
  { name: 'only for some classes of company', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} June 08, 2017 Information Technology Framework for the NBFC Sector Repealed only for NBFC-Top, Upper and Middle Layer\n` },
  { name: 'excluding a paragraph', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} (excluding Paragraph 2) 28.07.1995 Compromise or Negotiated Settlements\n` },
  { name: 'a definition in one paragraph', expect: ['amends 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} October 13, 2014 Definition of FSWM UCBs in second para of circular on Review of norms\n` },
  { name: 'a title that names the paragraph it amended is a whole circular', expect: ['repeals 201 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1. ${L(201, 'DOR.FIN.REC.No.45/03.10.119/2023-24')} Master Circular on Prepaid Payment Instruments - Amendments to paragraph 7.9\n` },
  { name: 'a table of specific paragraphs of circulars', expect: ['amends 201 -'],
    text: `This circular supersedes the instructions as given in the Annex.\nAnnex - Specific paragraphs of certain circulars that stand superseded\n1. ${L(201, 'DOR.CRE.REC.18/07.10.002/2023-24')} Priority Sector Lending\n` },
  { name: '"Annex to the circular" begins no list, and "partially repealed" is in part', expect: ['repeals 201 -', 'amends 202 -'],
    text: `A. List of circulars which shall stand repealed\n1\n${L(201, 'UBD.PCB.Cir.No.4/09.18.201/08-09')}\nAnnex to the circular stands repealed.\nB. List of circulars which shall stand partially repealed\n1\n${L(202, 'UBD.PCB.Cir.No.73/07.51.012/2013-14')}\n` },
  { name: 'a date column, then only some paragraphs of the circular', expect: ['amends 201 -'],
    text: `The circulars listed in Annex II stand repealed.\nAnnex II List of circulars\n1. ${L(201, 'DOR.LEG.REC/40/09.07.005/2021-22')} 18/08/2021 Paragraphs 5.2 and 5.3 of the circular on lockers\n` },
  { name: 'a table that also names what superseded each circular repeals neither', expect: ['unclear 201 -', 'unclear 202 -'],
    text: `The circulars listed in the Annexure are withdrawn.\nAnnexure\nS. No.\nCircular Referred\nCircular No. vide which Superseded\n1. ${L(201, 'DBOD.No.BP.BC.1/21.04.001/2001-02')} Audit of banks ${L(202, 'DBS.ARS.No.BC.2/08.91.001/2008-09')}\n` },
  { name: 'rows marked "a) Circular No."', expect: ['supersedes 201 -', 'supersedes 202 -'],
    text: `This circular is in supersession of the following circulars:\na) Circular No. ${L(201, 'CIR/MIRSD/10/2013')} dated October 28, 2013,\nb) Circular No. ${L(202, 'CIR/MIRSD/11/2013')} dated November 4, 2013.\n` },
  { name: 'rows numbered 19.1, 19.2 end where paragraph 20 begins', expect: ['supersedes 201 -', 'supersedes 202 -'],
    text: `This circular is in supersession of the following circulars:\n19.1. Circular No. ${L(201, 'CIR/MIRSD/10/2013')} dated October 28, 2013;\n19.2. Circular No. ${L(202, 'CIR/MIRSD/11/2013')} dated November 4, 2013.\n20. Stock exchanges are advised to:\n20.1. comply with ${L(203, 'CIR/MIRSD/12/2013')};\n20.2. amend the bye-laws;\n20.3. inform members.` },
  { name: 'rows that name the clause before the circular', expect: ['amends 201 -', 'amends 202 -'],
    text: `The following clauses of the circulars mentioned hereunder shall stand rescinded:\nA. Clause 5 of SEBI Circular No. ${L(201, 'CIR/DNPD/7/2011')} dated August 10, 2011;\nand B. Clause 3 of SEBI Circular No. ${L(202, 'CIR/DNPD/8/2011')} dated September 7, 2016.\n5. This circular shall come into force September 1, 2019.` },
  { name: 'where a removed circular went is not itself removed', expect: ['repeals 201 -'],
    text: `The circulars listed in the Annex stand withdrawn.\nAnnex\nList of circulars\n1. ${L(201, 'RPCD.FID.BC.No.53/12.01.001/2010-11')} Micro Credit, subsumed under ${L(202, 'FIDD.CO.FID.BC.No.1/12.01.033/2024-25')} dated April 1, 2024\n` },
  { name: 'RBI table: one serial line per row, a link or plain text in each', expect: ['repeals 201 -', 'repeals 202 -', 'repeals name:9 aug 76 cy no 1064 cl 1 76 77 facilities to the public|1976-08-09 -'],
    text: `2. Accordingly, the instructions listed in the Annex stand withdrawn.\n${heading}\n1.\n9-Aug-76\nCy.No.1064/CL.1-76/77\nFacilities to the Public\n2.\n2-Apr-85\n${L(201, 'DBOD.No.BP.BC.50/C.469-87')}\nMaintenance of Cash Ratio\n3.\n20-May-87\n${L(202, 'Subject of the third circular')}\nA long subject that goes on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on and on.` },
  { name: 'the contents page also says Annex, and only the real list counts', expect: ['repeals 201 -'],
    text: `1. The following circulars listed in the Annex stand repealed.\nContents\nAnnex ........ 4\nAnnex\nList of circulars\n1.\n${L(201, 'Some circular')}\n` },
  { name: 'a row about only some paragraphs is a partial change', expect: ['repeals 201 -', 'amends 202 -'],
    text: `The following circulars stand repealed.\nS No\nCircular No.\nDate\nSubject\n1.\n${L(201, 'DPSS.CO.PD.No. 147/02.14.003/ 2009-10')}\nJuly 22, 2009\nCash Withdrawal at Point-of-Sale\n2.\n${L(202, 'DPSS.CO.PD No.1465/02.14.003/2019-20')}\nOctober 1, 2020\nPara 5 and 6 of PPIs – Master Direction\n` },
  { name: 'to the extent they relate to: every row is a partial change', expect: ['amends 201 -', 'amends 202 -'],
    text: `4. Circulars listed in the Appendix shall stand rescinded to the extent they relate to this Master Circular.\nAppendix LIST OF RESCINDED CIRCULARS\n1. ${L(201, 'CIR/CFD/DIL/5/2011')} Disclosure of Price Information\n2. ${L(202, 'CIR/CFD/DIL/10/2012')} Redemption of IDRs\n` },
  { name: 'SEBI plain-text appendix: rows with a number, a date, long titles and a repeated page header', expect: ['repeals ref:ddhspod3/2024/47 -', 'repeals ref:cfddil2011/5 -', 'repeals ref:cfddil2016/47 -'],
    text: `With the issuance of this Master Circular, the circulars listed in the Appendix stand rescinded.\nAPPENDIX: List of circulars superseded by Master Circular S. No. Reference Number of Circular\n1. ${SEBI_REF} dated May 16, 2024 Master Circular for Credit Rating Agencies\n2. September 27, 2011 CIR/CFD/DIL/5/2011 Disclosure of Price Information ${'of past issues handled by Merchant Bankers '.repeat(6)}\nAPPENDIX: List of circulars superseded by Master Circular S. No.\n3. March 31, 2016 SEBI/HO/CFD/DIL/CIR/P/2016/47 Clarification regarding Indian Accounting Standards\nChapter 5 Something else\n4. Not part of the list ${'x'.repeat(30)}` },
  { name: 'a row with no number, link or date is not a circular', expect: [`repeals ${201} -`],
    text: `The circulars listed below stand repealed.\n1. Old letter on exchange of soiled notes\n2. ${L(201, 'DBOD.No.BP.BC.51/C.469-87')} Maintenance of Cash Ratio\n` },
  { name: 'in a master circular, what follows the contents page restates earlier circulars', kind: 'master circular',
    expect: ['supersedes name:aifs|2024-05-07 -', 'unclear name:circular|2010-03-05 -'],
    text: 'This Master Circular supersedes the Master Circular for AIFs dated May 07, 2024.\nTable of Contents\nChapter 1\nFMC circulars including Uniform Penalty Circular dated Mar 05, 2010 shall stand repealed.' },
  { name: 'prose after the rows ends the list', expect: ['repeals 201 -'],
    text: `The following circulars stand repealed.\nS No\n1.\n${L(201, 'DBOD.No.BP.BC.51/C.469-87')}\nMaintenance of Cash Ratio\nThis is an ordinary paragraph that follows the list and has nothing to do with it, and it is long enough that no table cell would be this wordy. Banks should read it with care, because it goes on to describe something else.\nBanks keep records.\n3.\n${L(202, 'DBOD.No.BP.BC.52/C.469-87')}\n` },
  // rbi:13779, shortened: a contents page, a provision that names regulations, a list without serial numbers, a footnote
  { name: 'a list without serial numbers is found past the contents page, and ends before the footnote',
    expect: ['repeals 201 -', 'repeals 202 -', 'repeals 203 -'],
    text: `D. Repeal and saving\n${anchor('Annex I')}\n${anchor('Annex IV')}\nIntroduction\n`
      + `(i) ${L(301, 'Permissible Capital Accounts Transactions Regulations, 2000')} notified vide Notification No. FEMA 1/2000-RB dated May 3, 2000.\n`
      + '42. With the issue of these Directions, the existing Directions relating to investment in debt instruments as set out in Annex IV, stand repealed.\n'
      + '43. Notwithstanding such repeal, any action taken under them shall continue to be valid.\n'
      + 'Annex I\n1. Eligible investors: Foreign Portfolio Investors\n2. Eligible instruments:\nAnnex IV\nList of circulars that are repealed\n'
      + `${L(201, 'A.P. (DIR Series) Circular No. 38 dated December 03, 2003')}\n${L(202, 'A.P. (DIR Series) Circular No. 53 dated December 17, 2003')}\n`
      + `${L(203, 'FMRD.FMD.No.01/14.01.006/2025-26 dated May 08, 2025')}\n`
      + `1 The categorisation of debt mutual fund schemes shall be as per the ${L(302, 'Master Circular for Mutual Funds dated June 27, 2024')}.` },
  { name: 'two different lists fit the label: possibly affected, never repealed', expect: ['unclear 201 -', 'unclear 202 -'],
    text: `The circulars listed in the Annex stand repealed.\nAnnex\nList of circulars\n1.\n${L(201, 'DBOD.No.BP.BC.51/C.469-87')}\nNotwithstanding such repeal, actions remain valid.\nAnnex\nList of circulars\n1.\n${L(202, 'DBOD.No.BP.BC.52/C.469-87')}\n` },
  { name: 'a range of serial numbers takes only those rows', expect: ['amends 202 -', 'amends 203 -'],
    text: `The circulars at Sr. Nos. 2-3 of the Appendix, to the extent they relate to brokers, shall stand rescinded.\nAppendix LIST OF CIRCULARS\n1. ${L(201, 'CIR/MIRSD/1/2011')} One\n2. ${L(202, 'CIR/MIRSD/2/2011')} Two\n3. ${L(203, 'CIR/MIRSD/3/2011')} Three\n` },
  { name: 'a serial range that the list does not fill is not clearly identified', expect: ['unclear 202 -'],
    text: `The circulars at Sr. Nos. 2-3 of the Appendix shall stand rescinded.\nAppendix LIST OF CIRCULARS\n1. ${L(201, 'CIR/MIRSD/1/2011')} One\n2. ${L(202, 'CIR/MIRSD/2/2011')} Two\n` },
  { name: 'a restated list is only said to be rescinded earlier, apart from the rows rescinded now', kind: 'master circular',
    expect: ['unclear 201 -', 'amends 202 -'],
    text: 'Vide Master Circular for Brokers dated August 09, 2024, the directions contained in the circulars listed out in the Appendix to that Master Circular were rescinded.\n'
      + 'In addition, the circulars listed out at Sr. Nos. 2-2 in the Appendix, to the extent they relate to brokers, shall stand rescinded.\n'
      + `Appendix LIST OF CIRCULARS\n1. ${L(201, 'CIR/MIRSD/1/2011')} One\n2. ${L(202, 'CIR/MIRSD/2/2011')} Two\n` },
  { name: 'under a sub-heading for another instrument, the rows were removed by that one', expect: ['repeals 201 -', 'unclear 202 -'],
    text: 'The circulars indicated in Annex I stand repealed.\nAnnex I\nList of circulars superseded\n'
      + `1. List of circulars superseded vide This circular\n${L(201, 'FMRD.DIRD.02/14.01.001/2023-24')}\n`
      + `2. List of circulars superseded vide the Call Money Directions, 2021\n${L(202, 'FMRD.DIRD.01/14.01.001/2020-21')}\n` },
  { name: 'numbered paragraphs are not a list of circulars', expect: [],
    text: 'The following stand repealed.\n1. The bank shall keep a register.\n2. The board shall review it every year.\n3. Returns are due by April 1, 2027.\n' },
  { name: 'sentences and sub-points after the rows are not circulars', expect: ['repeals 201 -'],
    text: `(a) The following circulars stand repealed.\n1.\n${L(201, 'DPSS.CO.PD.No.513/02.14.003/2011-12')}\n(b) Approvals granted remain valid.\n(c) The circulars so repealed shall be deemed to have been in force until then.\n` },
  { name: 'a table of something else after the list adds no circulars', expect: ['amends 201 -'],
    text: 'The circulars listed in the Appendix shall stand rescinded to the extent they relate to bankers.\n'
      + `Appendix LIST OF CIRCULARS\n1. ${L(201, 'CIR/MIRSD/1/2011')} One\n2. Board/ Committee meeting to approve allotment on the same day\n` },
  { name: 'words replaced by other words change part of the text', expect: ['amends 201 -'],
    text: `In ${L(201, 'the Sample Directions, 2025')}, in regulation 18, for the words "five days", the following shall be substituted, namely "ten days".` },
  { name: 'in partial modification amends, whatever the new instruction forbids', expect: ['amends 201 -'],
    text: `In partial modification of the instructions issued vide ${L(201, 'Circular No. 26')}, a dealer shall not offer such contracts.` },
  { name: 'a list whose heading is not about circulars is not clear', expect: ['unclear 201 -'],
    text: 'The circulars listed in Schedule 1 stand repealed.\n'
      + `Schedule 1 Fees payable by each member S. No. Name Amount\n1. ${L(201, 'CIR/MIRSD/1/2011')} dated June 1, 2011 Fee\n` },
  { name: 'two numbers in one row are two circulars', expect: ['repeals ref:afdpod2023/96 -', 'repeals ref:afdpod2024/27 -'],
    text: 'The circulars listed in the Appendix stand repealed.\nAppendix List of circulars S. No. Date Circular No. Subject\n'
      + '1. April 26, 2024 SEBI/HO/AFD/PoD/CIR/2024/027 SEBI/HO/AFD/PoD/CIR/2023/96 Restrictions on encumbrance\n' },
  { name: '"Complete" outside a status column changes nothing', expect: ['amends 201 -'],
    text: 'The circulars listed in the Appendix shall stand rescinded to the extent they relate to brokers.\n'
      + `Appendix LIST OF CIRCULARS S. No. Circular No. Subject\n1. ${L(201, 'CIR/MIRSD/1/2011')} Settlement to be Complete\n` },
  { name: 'the status is the last status word of the row', expect: ['amends 202 -'],
    text: 'The circulars listed in the Appendix shall stand rescinded to the extent they relate to brokers.\n'
      + 'Appendix LIST OF CIRCULARS S. No. Circular No. Subject Rescission Status\n'
      + `1. ${L(202, 'CIR/MIRSD/2/2011')} A Complete record of trades Partially rescinded to the extent of brokers\n` },
  { name: 'a repeal read by OCR is never more than possibly affected', expect: ['unclear ref:mrd2019/7 -'],
    text: '\uE003This circular repeals the circular CIR/MRD/2019/7 dated May 05, 2019.\n' },
  { name: 'the same words read from the text layer repeal', expect: ['repeals ref:mrd2019/7 -'],
    text: 'This circular repeals the circular CIR/MRD/2019/7 dated May 05, 2019.\n' },
  { name: 'a footnote that reports a removal', expect: ['unclear ref:mrd2025/18 -', 'unclear ref:mrd2025/37 -'],
    text: '27Inserted with CIR/MRD/2025/93 dated June 26, 2025 which supersedes the Circular no. CIR/MRD/2025/18 dated '
      + 'February 14, 2025 and Circular no.\nCIR/MRD/2025/37 dated March 21, 2025\n' },
  { name: 'a footnote that says a circular stands withdrawn', expect: ['unclear ref:mrd2022/151 -'],
    text: '12 Following the amendment, the circular CIR/MRD/2022/151 dated November 07, 2022 stands withdrawn.\n' },
  { name: 'a "Rescission Status" column says which rows went whole', expect: ['repeals 201 -', 'amends 202 -'],
    text: 'The circulars listed in the Appendix shall stand rescinded to the extent they relate to brokers.\n'
      + `Appendix LIST OF CIRCULARS S. No. Circular No. Subject Rescission Status\n1. ${L(201, 'CIR/MIRSD/1/2011')} One Complete\n`
      + `2. ${L(202, 'CIR/MIRSD/2/2011')} Two Partially rescinded to the extent it relates to brokers\n` },
  { name: 'a circular that repeals another is the subject, not repealed', expect: [], text: `${Z} repeals ${C}.` },
  { name: 'a ten digit serial broken by the page is one number', expect: ['repeals ref:ddhs2025/73 -'],
    text: 'The following circulars stand repealed.\n1. SEBI/HO/DDHS/CIR/P/2025/00000 00073 dated May 16, 2025 Electronic bidding\n' },
  { name: 'an annexure too jumbled for rows: what it names is possibly affected, its replacements are not', kind: 'master circular',
    expect: ['unclear name:circular|2011-09-27 -'],
    text: 'Table of Contents\nChapter 1\nAnnexure-41 Following FMC circulars shall stand repealed and relevant SEBI circulars shall apply.\n'
      + 'viii Guidelines on instruments FMC Circular dated Sep 27, 2011. CIR/MIRSD/03/2011 dated Jun 9, 2011.\n'
      + 'Annexure-42 Circular dated Oct 04, 2012 continues.\n' },
]
