import type { ReactNode } from 'react'

import type {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
  NoticeIssueChannelEnum,
  NoticeIssueKindEnum,
  NoticeIssueStatusEnum,
  NoticeReasonEnum,
  ReportTypeEnum,
} from '../gen/fetch/types.gen'

export const frontPageText = {
  heroTitle: 'Ritstjórn Jafnréttisstofu',
  heroImageAlt: 'Ritstjórn Jafnréttisstofu',
  heroDescription:
    'Hér má finna jafnréttisáætlanir og skýrslur um kynbundinn launamun, ásamt úrbótaáætlunum.',
  heildarlisti: {
    description:
      'Yfirlit yfir innsendingar sem eru óúthlutaðar og ekki í vinnslu',
    title: 'Innsendingar',
    href: '/yfirlit',
  },
  jafnrettisaetlanir: {
    description: 'Yfirlit jafnréttisáætlana og meðferð þeirra.',
  },
  urbotaaetlanir: {
    description: 'Yfirlit úrbótaáætlana og meðferð þeirra.',
  },
  sectionTitle: 'Staða mála',
  tabGeneral: 'Almennt',
  tabMine: 'Mín mál',
  statsTitle: 'Tölfræði',
  statsWindows: {
    last30: 'Síðustu 30 dagar',
    thisYear: 'Þetta ár',
    allTime: 'Allt saman',
  },
  statsIntros: {
    last30: 'Hlutfall mála eftir stöðu síðustu 30 daga.',
    thisYear: 'Hlutfall mála eftir stöðu á þessu ári.',
    allTime: 'Hlutfall mála eftir stöðu frá upphafi.',
  },
  partnerApplications: {
    title: 'Umsóknir þjónustuaðila',
    message: (count: number) =>
      count === 1
        ? 'Ein umsókn um að gerast þjónustuaðili bíður afgreiðslu.'
        : count % 10 === 1 && count % 100 !== 11
          ? `${count} umsókn um að gerast þjónustuaðili bíður afgreiðslu.`
          : `${count} umsóknir um að gerast þjónustuaðili bíða afgreiðslu.`,
    linkText: 'Skoða umsóknir',
  },
  panelExport: {
    title: 'Gagnaútdráttur',
    description:
      'Sía fyrirtæki eftir stöðu og innsendingum til þess að sækja lista í Excel.',
    linkText: 'Sækja lista',
  },
}

export const dataExportText = {
  heading: 'Gagnaútdráttur',
  heroDescription:
    'Veldu síur, sæktu listann og keyrðu hann út í Excel. Hægt er að sía bæði eftir fyrirtækjunum sjálfum og eftir því sem þau hafa skilað inn — listinn skilar alltaf fyrirtækjum. Útdrátturinn nær til allra sem síurnar skila, ekki bara þeirra sem sjást á skjánum.',
  imageAlt: 'Gagnaútdráttur',
  submit: 'Sækja lista',
  export: 'Sækja Excel',
  exportError: 'Ekki tókst að sækja Excel-skjalið. Reyndu aftur.',
  exportTooLarge:
    'Útdrátturinn er of stór til að sækja. Þrengdu síurnar og reyndu aftur.',
  exportUnauthorized:
    'Innskráningin er útrunnin. Endurhladdu síðuna og reyndu aftur.',
  // Only used when the API sends no filename, which it always does today.
  exportFallbackFileName: 'jafnrettisstofa-fyrirtaeki.xlsx',
  // The only count on the screen (the table's own is suppressed) and the
  // `aria-live` text, so what is drawn and what is announced are the same.
  resultCount: (count: number) =>
    count === 1 ? '1 fyrirtæki fannst' : `${count} fyrirtæki fundust`,
  // Announced, not just rendered: the results appear because a button was
  // pressed, so a screen reader has to be told the page changed.
  searching: 'Sæki lista…',
  emptyHeading: 'Engar færslur',
  emptyDescription: 'Engin færsla passar við síurnar. Prófaðu að víkka þær.',
  initialHeading: 'Veldu síur og sæktu listann',
  initialDescription:
    'Ekkert er sótt fyrr en þú ýtir á „Sækja lista“ — listarnir eru stórir og síurnar eiga að þrengja þá fyrst.',

  // --- Report criteria ---
  cardReport: 'Skýrslur',
  cardDates: 'Dagsetningar',
  typeLabel: 'Tegund',
  typePlaceholder: 'Veldu tegund',
  dateFrom: 'Frá',
  dateTo: 'Til',
  datePlaceholder: 'dd.mm.áááá',
  createdRange: 'Innsent',
  approvedRange: 'Samþykkt',
  validUntilRange: 'Gildir til',
  // Salary reports only — an equality plan has no period, so a bound here
  // excludes them. Worth saying in the label rather than leaving an admin to
  // work out why their jafnréttisáætlanir vanished.
  salaryPeriodRange: 'Launatímabil (aðeins skýrslugjöf)',

  adminGenderLabel: 'Kyn æðsta stjórnanda',
  adminGenderPlaceholder: 'Veldu kyn',
  cardGap: 'Launamunur',
  improvementPlanLabel: 'Úrbótaáætlun',
  improvementPlanPlaceholder: 'Veldu',
  // Named in full on BOTH controls. "Launamunur" alone would let an admin pick
  // whichever one they landed on first, and the two answer different questions:
  // the regulated figure sits under ~4%, the headline one routinely at 5–15%.
  rawGapRange: 'Óleiðréttur launamunur',
  oskyrtGapRange: 'Óskýrður (leiðréttur) launamunur',
  gapFrom: 'Frá',
  gapTo: 'Til',
  gapPlaceholder: 'Ekki valið',
  gapNoUpperBound: 'Ekkert efra mark',
}

export const overviewText = {
  heroTitle: 'Vinnslusvæði',
  heroDescription:
    'Hér má finna yfirlit yfir allar innsendar jafnréttisáætlanir og skýrslur um kynbundinn launamun, ásamt úrbótaáætlunum.',
  imageAlt: 'Innsendingar',
  breadcrumbOverview: 'Yfirlit',
  tabInnsendingar: 'Innsendingar',
  tabInProgress: 'Í vinnslu',
  tabAfgreitt: 'Afgreitt',
  resultsText: 'færslur fundust',
  noComments: 'Engar athugasemdir',
  waitingForAction: 'Beðið svara',
  companyQuarantined: 'Fyrirtæki er í vari',
  companyFinesStarted: 'Fyrirtæki er í dagsektarferli',
  openAdmin: 'Opna ritjstjórn',
  reviewerSelect: {
    label: 'Starfsmaður',
    placeholder: 'Óúthlutað',
  },
  filter: {
    heading: 'Leit og síun',
    placeholder: 'Sláðu inn leitarorð',
    categoryLabel: 'Mál',
    reviewerLabel: 'Starfsmaður',
    dateLabel: 'Dagsetning',
    typeLabel: 'Mál',
    companyLabel: 'Málsaðili',
    dateRangeLabel: 'Tímabil',
    dateFrom: 'Frá',
    dateFromPlaceholder: 'Veldu dagsetningu',
    dateTo: 'Til',
    dateToPlaceholder: 'Veldu dagsetningu',
    clearDates: 'Hreinsa dagsetningar',
    showDelayed: 'Sýna frestaðar úrbótaráætlanir',
  },
  createEqualityReport: {
    drawerLabel: 'Skrá jafnréttisáætlun',
    buttonLabel: 'Jafnréttisáætlun',
    heading: 'Ný jafnréttisáætlun',
    employeeCountHeading: 'Starfsmannafjöldi',
    successToast: 'Skýrsla send inn',
    inflightConflictToast:
      'Fyrirtækið er nú þegar með jafnréttisáætlun í stöðunni „{status}“. Ljúktu afgreiðslu hennar áður en ný jafnréttisáætlun er send inn.',
    // Choosing between the two representations the content may take.
    contentModeHeading: 'Innihald jafnréttisáætlunar',
    contentModeText: 'Slá inn texta',
    contentModePdf: 'Hlaða upp PDF',
    pdfPlaceholder: 'Veldu PDF skrá með jafnréttisáætlun fyrirtækisins',
    choosePdf: 'Velja skrá',
    switchPdf: 'Skipta um skrá',
    pdfTooLarge: 'Skráin er of stór. Hámarksstærð er 4 MB.',
    textTooLarge: 'Textinn er of stór. Hámarksstærð er 4 MB.',
    pdfNotAPdf: 'Skráin er ekki PDF. Veldu skrá sem endar á .pdf.',
    pdfReadError: 'Ekki tókst að lesa skrána. Prófaðu aftur.',
  },
  createSalaryReport: {
    drawerLabel: 'Skrá skýrslugjöf',
    buttonLabel: 'Skýrslugjöf',
    heading: 'Ný skýrslugjöf',
    excelHeading: 'Excel innflutningur',
    excelPlaceholder: 'Veldu Excel skrá til að flytja inn gögnin',
    switchFile: 'Skipta um skrá',
    chooseFile: 'Velja skrá',
    downloadTemplate: 'Sækja sniðmát',
    deviationsHeading: 'Frávik',
    deferLabel: 'Fresta skilum frávika',
    deferReasonLabel: 'Ástæða frestunar',
    employeeCountHeading: 'Starfsmannafjöldi',
    dataBasisHeading: 'Viðmiðunartímabil launagagna',
    dataBasisLabel: 'Launagögn miðast við',
    dataBasisMonthOption: 'Tiltekinn mánuð',
    dataBasisAverageOption: 'Tólf mánaða meðaltal',
    dataBasisMonthLabel: 'Mánuður',
    excelSuccessToast: 'Excel skrá flutt inn',
    excelErrorToast: 'Villa við innflutning á Excel skrá',
    excelErrorTitle: 'Ekki tókst að lesa Excel skrána',
    excelErrorIntro: 'Lagfærðu eftirfarandi atriði og reyndu aftur:',
    successToast: 'Skýrslugjöf send inn',
    deviations: {
      analyzing: 'Greini frávik…',
      analyzeError:
        'Ekki tókst að greina frávik. Reyndu að flytja skrána inn aftur.',
      none: 'Óskýrður launamunur er undir viðmiði. Engar úrbætur nauðsynlegar — hægt er að senda skýrsluna beint inn.',
      // ⚠️ Remedy-NEUTRAL by design. This used to read "Launahækkun þessara
      // starfsmanna færir hann undir viðmiðið" — naming a specific remedy (a
      // pay rise) and asserting an arithmetic outcome, neither of which the
      // process requires: the company files a reason and an action per listed
      // employee, and improvement is demonstrated at company level at the next
      // report. It was also simply false whenever the set cannot close the gap.
      // State the observation and the obligation; say nothing about the fix.
      intro:
        'Þessir starfsmenn bera óskýrðan launamun fyrirtækisins — laun þeirra víkja frá því sem starfsmatsstig þeirra gefa til kynna. Skráðu ástæður og aðgerðir. Skráðu úrbætur í hópa eða frestaðu skilum þeirra.',
      /**
       * ⚠️ Direction-specific, and shown PER GROUP rather than per row.
       *
       * The explanation fields live on `report_outlier_group`, not on the
       * employee join, and the submitter composes groups freely — so a group
       * can legitimately hold someone paid below their stig and someone paid
       * above. That is why there are three variants and not two: `mixed` is a
       * real case, not a fudge.
       *
       * The two questions are genuinely different. Asked about someone above
       * the line, the likeliest honest answer is that the job evaluation is
       * wrong — in which case the correction is to the evaluation and nobody's
       * pay moves. Sharing one prompt would hide that.
       */
      directionPrompt: {
        below:
          'Laun þessara starfsmanna eru LÆGRI en starfsmatsstig þeirra gefa til kynna. Skráðu hvers vegna og hvað verður gert.',
        above:
          'Laun þessara starfsmanna eru HÆRRI en starfsmatsstig þeirra gefa til kynna. Skráðu hvers vegna — ef starfsmatið vanmetur starfið er úrbótin að endurskoða matið, ekki launin.',
        mixed:
          'Í þessum hópi eru bæði starfsmenn með lægri og hærri laun en starfsmatsstig þeirra gefa til kynna. Skráðu ástæður sem eiga við hópinn í heild.',
      },
      /** Suffix on the Frávik cell, so a row states its own direction. */
      directionBelow: 'undir',
      directionAbove: 'yfir',
      /**
       * Added when `minimumSetClosesGap === false`.
       *
       * ⚠️ The MEANING of this flag inverted with the two-directional set. It
       * used to mean "the listed employees do not account for the whole gap,
       * because the rest of it sits with people we cannot reach" — and this
       * string said exactly that, naming the overpaid side as the unreachable
       * part. The set now reaches that side, so the old text described the
       * opposite of the truth.
       *
       * It now means the correction OVERSHOOTS: bringing these employees onto
       * the line would carry óskýrt past the benchmark in the other direction,
       * so no subset of them lands inside it. Still no figures — quantifying it
       * would imply the exact pay changes the process never asks for.
       */
      introDoesNotClose:
        'Athugið: launamunur fyrirtækisins verður ekki færður undir viðmiðið með þessum starfsmönnum einum. Skráðu samt ástæður og aðgerðir — úrbætur eru sýndar á fyrirtækinu í heild við næstu skil.',
      postponeOption: 'Fresta skilum frávika',
      tableEmployee: 'Starfsmaður',
      tableSalary: 'Tímakaup',
      tableExpected: 'Væntanlegt tímakaup',
      tableDifference: 'Frávik',
      tableContribution: 'Hlutur af óskýrðu',
      createGroup: 'Búa til frávikahóp úr völdum',
      groupHeading: 'Frávikahópur',
      groupMembers: 'Starfsmenn',
      removeGroup: 'Fjarlægja hóp',
      reasonLabel: 'Ástæða fráviks',
      actionLabel: 'Aðgerðir til úrbóta',
      signatureNameLabel: 'Nafn ábyrgðaraðila',
      signatureRoleLabel: 'Starfsheiti ábyrgðaraðila',
      /**
       * The date the company commits to for THIS group — not the report-wide
       * 'Frestur til úrbóta' the Directorate imposes. The picker is bounded to
       * the same window the API enforces (future, within the next reporting
       * cycle), so an out-of-range date cannot be picked in the first place.
       */
      remedyDateLabel: 'Dagsetning úrbóta',
      remedyDatePlaceholder: 'Veldu dagsetningu',
      unassignedWarning:
        'Öll frávik verða að tilheyra frávikahópi áður en hægt er að senda inn.',
      incompleteGroupWarning:
        'Fylltu út allar upplýsingar fyrir hvern frávikahóp.',
    },
    missingEqualityTitle: 'Samþykkta jafnréttisáætlun vantar',
    missingEqualityMessage:
      'Ekki er hægt að senda inn skýrslugjöf fyrir þetta fyrirtæki fyrr en það er með samþykkta jafnréttisáætlun í gildi. Skráðu jafnréttisáætlun fyrst.',
    missingEqualityToast:
      'Fyrirtækið er ekki með samþykkta jafnréttisáætlun í gildi. Skráðu jafnréttisáætlun áður en skýrslugjöf er send inn.',
    inflightConflictToast:
      'Fyrirtækið er nú þegar með skýrslugjöf í stöðunni „{status}“. Ljúktu afgreiðslu hennar áður en ný skýrslugjöf er send inn.',
  },
}

export const reportText = {
  heroTitle: 'Vinnslusvæði',
  heroDescription:
    'Forem ipsum dolor sit amet, consectetur adipiscing elit. Nunc vulputate libero et velit interdum, ac aliquet odio mattis.',
  breadcrumbOverview: 'Yfirlit',
  sidebarTitle: 'Upplýsingar',
  /**
   * The documents an approval emails to the company. Reviewers can open them at
   * any status, which is the point: the document should be read before the
   * approval that sends it, not after.
   */
  documents: {
    heading: 'Skjöl',
    report: 'Skoða skýrslu (PDF)',
    improvementPlan: 'Skoða úrbótaáætlun (PDF)',
    hint: 'Skjölin sem fyrirtækið fær í tölvupósti við afgreiðslu.',
    /**
     * Shown instead of the úrbótaáætlun button when the report has no outlier
     * groups, so the block still says what the company will receive.
     *
     * ⚠️ States only that no plan accompanies the report, never WHY. An empty
     * lágmarksmengi has three distinct causes (under the benchmark, over it with
     * no viable minimum set, or no computable gap at all) and the salary tab and
     * the report PDF each spell out which. Guessing one here would contradict
     * them.
     */
    noImprovementPlan: 'Engin úrbótaáætlun fylgir þessari skýrslu.',
  },
  tabEquality: 'Jafnréttisáætlun',
  tabCompany: 'Fyrirtækið',
  tabSalary: 'Skýrslugjöf',
  tabsLabel: 'Skýrsla',
  stepApproved: 'Afgreitt',
  comments: {
    heading: 'Athugasemdir',
    label: 'Athugasemd',
    placeholder: 'Bættu við athugasemd',
    sendToApplicant: 'Sýnilegt innsendanda',
    externalDisabledHint:
      'Aðeins skýrslur í vinnslu er hægt að senda til innsendanda.',
    submit: 'Vista athugasemd',
    visibleToApplicant: 'Sýnileg innsendanda',
    seeAllComments: 'Sjá allar athugasemdir',
    createError: 'Villa við að vista athugasemd',
    externalSuccess:
      'Athugasemd send til innsendanda. Skýrslan er opin til breytinga á Ísland.is.',
    deleteError: 'Villa við að eyða athugasemd',
    deleteSuccess: 'Athugasemd eytt',
  },
  statusSelect: {
    successToast: 'Uppfærsla á stöðu tókst.',
    errorToast: 'Villa við að uppfæra stöðu. Vinsamlegast reyndu aftur síðar.',
    assignButton: 'Færa í vinnslu',
    approveButton: 'Samþykkja',
    denyButton: 'Hafna',
  },
  communicationStatus: {
    label: 'Staða samskipta',
  },
  externalCommentModal: {
    heading: 'Senda athugasemd til innsendanda',
    description:
      'Athugasemdin er sýnileg innsendanda og skýrslan verður opnuð til breytinga. Þú getur breytt textanum hér áður en hann er sendur.',
    warningTitle: 'Athugið',
    warningMessage: 'Innsendandi fær skýrsluna opna til breytinga á Ísland.is.',
    bodyLabel: 'Athugasemd',
    submitButton: 'Senda til innsendanda',
  },
  employeeSelect: {
    label: 'Starfsmaður',
  },
  detailFields: {
    isatCode: 'ÍSAT atvinnugreinaflokkun',
    companyAdminGender: 'Kyn æðsta stjórnanda',
    employeeCount: 'Fjöldi starfsmanna',
    address: 'Heimilisfang',
    city: 'Sveitarfélag',
    province: 'Landshluti',
    fines: 'Dagsektir',
    email: 'Netfang',
  },
  companyTab: {
    companyInfoHeading: 'Upplýsingar fyrirtækis',
    averageEmployeesHeading: 'Meðalfjöldi starfsmanna',
    genderNeutralRegistry: 'Hlutlaus skráning kyns í Þjóðskrá',
    totalCount: 'Samtals',
    subsidaries: 'Dótturfélög',
    sincePrevious: 'frá síðustu',
    comparedWith: (type: string, date: string) =>
      `Borið saman við skýrslugjöfina á undan: ${type}, ${date}.`,
    noPrevious: 'Engin fyrri skýrslugjöf með starfsmannafjölda.',
    previousLoadError: 'Ekki tókst að sækja fyrri skýrslugjöf til samanburðar.',
    viewHistory: 'Skoða starfsmannafjöldasögu',
  },
  denialModal: {
    heading: 'Höfnun skýrslu',
    description:
      'Vinsamlegast gerðu grein fyrir ástæðu höfnunar. Athugið að afrit af þessum texta er sent til innsendanda.',
    warningTitle: 'Athugið',
    warningMessage: 'Þessi aðgerð er óaftukræf og mun vísa skýrslunni frá.',
    reasonLabel: 'Ástæða höfnunar',
    submitButton: 'Vista',
  },
  equalityTab: {
    emptyTitle: 'Engin jafnréttisáætlun',
    emptyMessage:
      'Engin jafnréttisáætlun fannst fyrir þessa skýrslu. Vinsamlegast hafðu samband við fyrirtækið til að fá frekari upplýsingar.',
    // A salary report filed against a certificate from the retired register.
    // There is no plan to render here and there never was — the company was
    // certified before this system took over — so the tab has to say that
    // rather than fall through to "engin jafnréttisáætlun", which claims the
    // opposite of what the register records.
    legacyTitle: 'Jafnréttisáætlun úr eldra kerfi',
    legacyMessage:
      'Þessari launagreiningu var skilað á grundvelli jafnréttisáætlunar sem var í gildi í eldra skráningarkerfi Jafnréttisstofu. Áætlunin sjálf var aldrei skráð í þetta kerfi og er því ekki aðgengileg hér — sjá flipann „Eldri gögn“ á fyrirtækinu.',
    legacyValidUntilLabel: 'Gildir til',
    // A salary report filed by a sveitarfélag with no plan in force. They may
    // file regardless of their equality report, so the absence is not a gap
    // in this report, and the empty state's wording would suggest it was.
    exemptTitle: 'Engin jafnréttisáætlun tengd',
    exemptMessage:
      'Sveitarfélögum er heimilt að skila launagreiningu óháð stöðu jafnréttisáætlunar. Engin jafnréttisáætlun var í gildi þegar þessari launagreiningu var skilað.',
    approvedDateLabel: 'Dagsetning samþykktar',
    expiryLabel: 'Gildistími',
    responsibleLabel: 'Ábyrgðaraðili',
    // The embedded PDF viewer, for plans the company uploaded as a file.
    pdfFrameTitle: 'Jafnréttisáætlun fyrirtækisins',
    pdfOpenInNewTab: 'Opna í nýjum flipa',
    // Supporting files the company sent with the plan, e.g. an Excel action
    // plan. Downloaded, never shown inline.
    attachmentsTitle: 'Fylgiskjöl',
    attachmentsError: 'Ekki tókst að sækja fylgiskjöl.',
    attachmentDownload: 'Sækja',
  },
  salaryTab: {
    /**
     * Shown only on a v5 report with kynsegin. "Karlar og konur" is the
     * default: the figures the regulation asks for, as the salary PDF prints
     * them. "Með kynsegin" adds kynsegin to every descriptive figure. The
     * binding men vs women gap and verdict read the same in both.
     */
    viewSwitch: {
      legend: 'Sýna niðurstöður fyrir',
      menAndWomen: 'Karlar og konur',
      withNeutral: 'Með kynsegin',
      menAndWomenHint:
        'Niðurstöður karla og kvenna, eins og reglugerðin kveður á um. Kynsegin starfsfólk er ekki með í neinum tölum.',
      withNeutralHint:
        'Kynsegin starfsfólk bætist við meðaltímakaup, dreifingu, aukagreiðslur og viðbótarlaun, samtölur og ábendingar. Launamunur karla og kvenna og niðurstaða gagnvart viðmiði eru óbreytt.',
    },
    emptyTitle: 'Engin skýrslugjöf ',
    emptyMessage:
      'Engin skýrslugjöf fannst. Vinsamlegast hafðu samband við fyrirtækið til að fá frekari upplýsingar.',
    outliersPostponedTitle: 'Frestur á úrbótaáætlun.',
    outliersPostponedMessage:
      'Fyrirtækið hefur óskað eftir fresti við skil á úrbótaáætlun.',
    dataBasisLabel: 'Viðmiðunartímabil launagagna',
    dataBasisMonth: 'Tiltekinn mánuður',
    dataBasisAverage: 'Tólf mánaða meðaltal',
    dataBasisMissing: 'Ekki tilgreint',
    wageGapDescription:
      'Munur á meðaltímakaupi karla og kvenna, án leiðréttingar. Ekki borið við viðmið.',
    avgSalaryMale: 'Meðaltímakaup karla',
    avgSalaryFemale: 'Meðaltímakaup kvenna',
    // Rendered only when `result.neutralComparison` is non-null — the single
    // gate for every kynsegin element on this page.
    avgSalaryNeutral: 'Meðaltímakaup kynsegin',
    wageGapLabel: 'Óleiðréttur launamunur',

    /**
     * ── The two gap figures ──────────────────────────────────────────────────
     *
     * Deliberately in SEPARATE groups, not side by side. Óleiðréttur sits with
     * the two meðaltímakaup figures it is computed from, which makes it
     * self-verifying: subtract the two averages and you get it. Leiðréttur sits
     * alone as the compliance figure.
     *
     * Keeping them apart matters because they do NOT nest — leiðréttur can
     * legitimately exceed óleiðréttur when the job-score mix favours the
     * lower-paid group — so putting them adjacent invites a comparison that
     * does not hold.
     */
    unadjustedGroupHeading: 'Meðaltímakaup og hrátt bil',
    adjustedGroupHeading: 'Leiðréttur launamunur',
    adjustedLabel: 'Leiðréttur launamunur',
    adjustedDescription:
      'Sá hluti launamunar sem starfsmatsstig skýra ekki. Þetta er talan sem borin er við viðmiðið.',
    benchmarkLabel: 'Viðmið',
    benchmarkWithin: 'Undir viðmiði',
    benchmarkExceeded: 'Yfir viðmiði',
    disfavourFemale: 'í óhag kvenna',
    disfavourMale: 'í óhag karla',
    disfavourNone: 'engin átt',
    // No longer a StatisticCard: it is a count of rows in the table below, not
    // a figure to be read against the other two, so it reads as a subtitle on
    // the Úrbótaáætlun heading instead.
    minimumSetLabel: 'Starfsmenn í úrbótaáætlun',
    minimumSetNone: 'Engir',
    cohortCountsLabel: 'Fjöldi í greiningu',
    cohortMale: 'karlar',
    cohortFemale: 'konur',
    /**
     * Calculation v5: kynsegin are outside the binding men vs women gap, so
     * wherever its cohort counts are printed, the ones left out are named too —
     * otherwise the counts silently stop adding up to the workforce.
     */
    cohortNeutralExcludedPrefix: 'Kynsegin starfsfólk',
    cohortNeutralExcludedSuffix: 'er ekki með í þessum útreikningi.',

    /**
     * ── Unavailable states ───────────────────────────────────────────────────
     *
     * The API sends enum codes only, never Icelandic, so the mapping lives
     * here. `cannotCompute` is the heading; the blocker keys explain why.
     *
     * ⚠️ Never render 0% for an unavailable gap. A company that cannot be
     * measured is not a company without a pay gap, and "0%" states the opposite
     * of what is known.
     */
    cannotCompute: 'Ekki hægt að reikna',
    blockers: {
      EMPTY_MALE_COHORT:
        'Engir karlar í skýrslunni, því er ekki unnt að reikna launamun milli kynja.',
      EMPTY_FEMALE_COHORT:
        'Engar konur í skýrslunni, því er ekki unnt að reikna launamun milli kynja.',
    },
    warnings: {
      ROWS_EXCLUDED_NON_POSITIVE_WAGE:
        'Starfsmenn með ógilt tímakaup voru undanskildir útreikningi.',
      NO_SCORE_OVERLAP:
        'Starfsmatsstig kynjanna skarast ekki. Það er raunveruleg niðurstaða — algjör kynjaskipting starfa — en leiðrétta talan byggir þá á framreikningi utan gagnasviðs.',
      NO_SCORE_VARIATION:
        'Öll starfsmatsstig eru eins, því er ekki unnt að greina hvað stig skýra.',
      // "Með kynsegin" only. The PDF and the "Karlar og konur" view leave it
      // out: they read as if kynsegin did not exist.
      NEUTRAL_EXCLUDED_FROM_GAP:
        'Launamunur er reiknaður milli karla og kvenna. Kynsegin starfsfólk er ekki með í þessum útreikningi; launamunur karla og kynsegin er sýndur sér, til upplýsinga.',
    },

    /**
     * ── Karlar og kynsegin (calculation v5) ──────────────────────────────────
     *
     * FOR INFORMATION ONLY. Same method as the binding figures, over a men +
     * kynsegin fit, but it decides nothing: no benchmark, no Yfir/Undir viðmiði,
     * no úrbótaáætlun. The description says so first, because on screen it
     * looks like the binding block above it. "Með kynsegin" only; the PDF
     * never shows it.
     */
    neutralComparison: {
      heading: 'Launamunur karla og kynsegin',
      description:
        'Til upplýsinga — ekki borið við viðmið og kallar ekki á úrbótaáætlun. Reiknaður með sömu aðferð, með karla sem samanburðarhóp.',
      headcountLabel: 'Fjöldi kynsegin starfsfólks',
      rawLabel: 'Óleiðréttur launamunur',
      adjustedLabel: 'Leiðréttur launamunur',
      disfavourNeutral: 'í óhag kynsegin',
      disfavourMale: 'í óhag karla',
      disfavourNone: 'engin átt',
      blockers: {
        EMPTY_MALE_COHORT:
          'Engir karlar í skýrslunni, því er ekki unnt að bera laun kynsegin saman við laun karla.',
        EMPTY_NEUTRAL_COHORT:
          'Ekkert kynsegin starfsfólk með gilt tímakaup, því er ekki unnt að bera laun kynsegin saman við laun karla.',
      },
    },

    /**
     * ── Chart annotations ────────────────────────────────────────────────────
     *
     * The fitted line printed in words. Skurðpunktur is predicted pay at score
     * 0, which no real job has, so the label stays deliberately vague about it.
     */
    // The readout describes the POOLED LOG CURVE now drawn on the chart, not
    // the old level-space straight line. `Hallatala`/`Skurðpunktur` are gone
    // with it: a log-space slope is not kr./klst. per stig, and printing it
    // under that label would be a unit error on a government page.
    /**
     * ⚠️ Why the line bends, said once and plainly.
     *
     * The curvature is the single most-questioned thing on this page — it looks
     * like a modelling flourish and is in fact the whole model. Pay is fitted as
     * a constant PERCENTAGE rise per stig, and a constant percentage compounds,
     * so the line must bend in krónur. It is straight in log space, which is the
     * space it was fitted in.
     *
     * Kept next to the growth figure rather than buried in a tooltip: the two
     * explain each other. "+32,6% á hver 100 stig" is exactly why the gap
     * between successive 100-stig steps widens as you go right.
     */
    chartCurveNote:
      'Viðmiðslínan sveigist vegna þess að væntanlegt tímakaup hækkar um fast HLUTFALL á hvert stig, ekki fasta krónutölu — og hlutfallshækkun leggst við sjálfa sig. Í krónum verður hvert 100 stiga þrep því stærra en það síðasta.',
    regressionHeading: 'Viðmiðslína',
    curveGrowthLabel: 'Hækkun á hver 100 stig',
    curveGrowthHint: 'Hlutfallsleg hækkun á væntanlegu tímakaupi',
    /**
     * The krónur anchor for the growth figure above.
     *
     * ⚠️ This replaces the skurðpunktur, which is `exp(intercept)` — expected
     * pay at ZERO stig, a score no job holds. Printing it invited a reader to
     * treat a meaningless extrapolation as a floor. Expected pay at the cohort's
     * MEAN score is a real point on the curve, inside the data, and it gives the
     * percentage something concrete to be a percentage of.
     */
    curveAtMeanLabel: 'Væntanlegt tímakaup við meðalstig',
    curveAtMeanHint: 'Punktur á línunni við meðalstig starfsmanna',
    curveUnavailable: 'Viðmiðslína ekki reiknanleg fyrir þessi gögn',
    rSquaredLabel: 'R²',
    rSquaredHint: 'Hve mikið af launabreytileikanum stigin skýra',
    noDataMessage: 'Engin launagögn til að birta',
    cohort: {
      label: 'Starfsmenn í greiningu',
      male: 'karlar',
      female: 'konur',
      neutral: 'kynsegin',
      separator: ' · ',
      // Which convention produced the counts, stated rather than assumed: a
      // reviewer counting heads against the company's own records needs to
      // know. Before calculation v5 the counts split men against
      // women-and-kynsegin, exactly as every figure on such a report does.
      hintLegacy:
        'Kynsegin og hlutlaus skráning kyns eru talin með konum, eins og í öllum útreikningum á síðunni.',
      // From v5, kynsegin are their own cohort and outside the binding gap.
      hintNeutral:
        'Kynsegin eru talin sér. Launamunur er reiknaður milli karla og kvenna; launamunur karla og kynsegin er sýndur sér, til upplýsinga.',
    },
    chartTitle: 'Stig á móti reglulegu tímakaupi',
    chartDescription:
      'Viðmiðslínan er væntanlegt tímakaup eftir stigum. Launafrávik hvers starfsmanns er mælt frá henni, og úrbótaáætlun getur tekið til starfsmanna á báða vegu — bæði undir línunni og yfir henni.',
    /**
     * "Með kynsegin" only. The drawn line stays the binding men vs women fit,
     * but there ábendingar are measured against the gender-blind fit over every
     * employee, so a marked point can sit on the other side of the line.
     */
    chartDescriptionWithNeutral:
      'Ábendingar eru mældar frá línu yfir allt starfsfólk, ekki frá viðmiðslínunni.',
    chartScaleScore: 'stig',
    chartScaleCurrency: 'kr./klst.',
    chartRegressionSeries: 'Væntanlegt tímakaup',
    chartTooltipScore: 'Stig',
    chartTooltipSalary: 'Tímakaup',
    /**
     * ── Chart hover ──────────────────────────────────────────────────────────
     *
     * ⚠️ The tooltip is per-POINT, not per-axis-position. It used to run in
     * recharts' default axis mode, which snapped to the nearest stig, drew a
     * vertical cursor and showed whatever series happened to sit at that x —
     * including the curve. A reviewer hovering a dot got figures that were not
     * that dot's.
     */
    chartTooltip: {
      employee: 'Starfsmaður',
      gender: 'Kyn',
      score: 'Stig',
      salary: 'Tímakaup',
      /**
       * Shorter than the same field's label in the tables (`Væntanlegt
       * tímakaup`) on purpose: this one sits in a floating card over the plot,
       * and the full label made the card wide enough to cover the dots a
       * reviewer is comparing against. Nothing is lost — it sits directly under
       * `Tímakaup`, and the value carries its own kr./klst.
       */
      expected: 'Væntanlegt',
      deviation: 'Launafrávik',
      /**
       * Only on a marked dot, and the wording follows WHICH list the report has.
       * The two can never both apply: a lágmarksmengi exists only above the
       * benchmark, ábendingar rows only below it.
       */
      inMinimumSet: 'Í úrbótaáætlun',
      isAbending: 'Ábending — engra skýringa krafist',
      /**
       * On a kynsegin dot (calculation v5): it has no Væntanlegt or
       * Launafrávik, because those are measured from the men vs women curve
       * drawn on the chart, which kynsegin are not part of.
       */
      notInGap: 'Ekki með í útreikningi launamunar karla og kvenna',
    },
    /**
     * The ring on a marked dot, named in the legend so the mark is never a
     * mystery. Same either/or as `chartTooltip` above.
     */
    chartMarkedLegend: {
      minimumSet: 'Í úrbótaáætlun',
      abending: 'Ábending',
    },
    hourlyUnit: 'kr./klst.',
    outlierTable: {
      heading: 'Úrbótaáætlun',
      numberHeader: 'Númer',
      roleHeader: 'Starf',
      genderHeader: 'Kyn',
      deviationHeader: 'Launafrávik',
      groupLabel: 'Hópur',
      reasonLabel: 'Ástæða',
      actionLabel: 'Aðgerð',
      signatureNameLabel: 'Nafn undirritanda',
      signatureRoleLabel: 'Hlutverk undirritanda',
      /**
       * ⚠️ Distinct from `remedyDeadlineLabel` ('Frestur til úrbóta') further
       * down, and the two sit close enough on screen to be confused. That one is
       * the deadline imposed on the WHOLE report (`report.correctionDeadline`);
       * this is the date the company itself committed to for THIS group.
       */
      remedyDateLabel: 'Dagsetning úrbóta',
      points: 'Stig',
      salary: 'Tímakaup',
      predictedSalary: 'Væntanlegt tímakaup',
      /**
       * The column that actually explains why a row is listed. The deviation is
       * about the individual; this is their share of the company-wide óskýrt
       * figure, which is what the lágmarksmengi is selected on.
       */
      contributionShareHeader: 'Hlutur af óskýrðu',
      emptyMinimumSet:
        'Engar úrbætur nauðsynlegar — óskýrður launamunur er undir viðmiði.',
      /**
       * Mirrors the submitter-facing prompt so a reviewer reads the same
       * question the company was asked. Chosen per group by folding the
       * members' `payStatus`; `mixed` is a real case because the explanation
       * lives on the group and groups may span both directions.
       */
      directionPrompt: {
        below:
          'Laun þessara starfsmanna eru lægri en starfsmatsstig þeirra gefa til kynna.',
        above:
          'Laun þessara starfsmanna eru hærri en starfsmatsstig þeirra gefa til kynna.',
        mixed:
          'Hópurinn nær yfir starfsmenn með bæði lægri og hærri laun en starfsmatsstig þeirra gefa til kynna.',
      },
      /** Suffix on the Launafrávik cell, so a row states its own direction. */
      directionBelow: 'undir',
      directionAbove: 'yfir',
    },
    /**
     * ── Ábendingar um launadreifingu ─────────────────────────────────────────
     *
     * ⚠️ **A DIFFERENT INSTRUMENT from the úrbótaáætlun above**, and this copy has
     * one job above all others: make sure nobody reads it as the same one. The
     * úrbótaáætlun obliges the employer to record an ástæða and an aðgerð for each
     * person named, and a reviewer approves on those explanations. This asks for
     * nothing, is submitted nowhere, and cannot affect how the report is decided.
     *
     * It exists because óskýrður launamunur is a difference between the cohorts'
     * MEAN deviations, so deviations that offset each other inside one cohort
     * cancel exactly. A company can sit comfortably under 3,9% while individuals
     * are a long way off the line — and the statutory figure is silent about them,
     * correctly, because there is no gender gap to report.
     *
     * ⚠️ Deliberately its own keys rather than reaching into `outlierTable`. The
     * two words they would share are cheaper duplicated than a coupling that
     * invites someone to merge the tables.
     *
     * Addressed to the EMPLOYER, not the reviewer: the person who can go and look
     * at the underlying data works inside the company.
     */
    payDispersion: {
      heading: 'Ábendingar um launadreifingu',
      intro:
        'Laun þessara starfsmanna víkja meira frá starfsmatsstigum þeirra en launadreifing fyrirtækisins skýrir.',
      /**
       * ⚠️ Load-bearing. Without this sentence the table reads as a second, softer
       * úrbótaáætlun, and a reviewer starts asking the company to account for
       * rows it owes no account of.
       */
      noObligation:
        'Engra skýringa er krafist og ekkert þarf að skrá — þetta eru ekki frávik í skilningi úrbótaáætlunar og hafa engin áhrif á afgreiðslu skýrslunnar. Ábendingin er til fyrirtækisins sjálfs: gögnin gætu þurft nánari skoðun innanhúss.',
      /**
       * The context that makes the selection explicable. Without it a reader asks
       * why someone 30% off the line is listed while someone 25% off is not — the
       * answer being that the cut-off is measured in the company's OWN spread, not
       * in percent.
       *
       * ⚠️ Deliberately no longer ends "hér eru starfsmenn sem víkja X staðalvik
       * eða meira frá henni". That sentence defined the list by the threshold
       * alone, which stopped being true when the list became the most extreme few
       * per direction. The threshold still appears, in `counts`, where it
       * describes the POOL rather than the list.
       */
      spreadNote: (down: string, up: string) =>
        `Dæmigerð dreifing um línuna hjá þessu fyrirtæki er ${down} til ${up}.`,
      allClear:
        'Engar ábendingar — laun engra starfsmanna víkja meira frá starfsmatsstigum sínum en launadreifing fyrirtækisins skýrir.',
      /**
       * ⚠️ Each of these is a state that is NOT "all clear", and must not be
       * rendered as an empty table. "Cannot be assessed" and "nothing to report"
       * are different answers.
       */
      blockers: {
        COHORT_TOO_SMALL:
          'Of fáir starfsmenn til að meta launadreifingu áreiðanlega — það þarf að minnsta kosti 12.',
        NO_SCORE_VARIATION:
          'Öll starfsmatsstig eru eins, því liggur ekkert væntanlegt tímakaup fyrir til að víkja frá.',
        GAP_NOT_COMPUTABLE:
          'Launadreifing verður ekki metin því ekki var unnt að reikna væntanlegt tímakaup.',
      },
      numberHeader: 'Númer',
      genderHeader: 'Kyn',
      points: 'Stig',
      salary: 'Tímakaup',
      predictedSalary: 'Væntanlegt tímakaup',
      deviationHeader: 'Launafrávik',
      /** The column that explains the selection — see `spreadNote`. */
      spreadHeader: 'Staðalvik frá línu',
      directionBelow: 'undir',
      directionAbove: 'yfir',
      /** Sub-heading per direction. Distinct from `directionBelow`/`Above`, which
       *  are the lowercase words used inside the Launafrávik cell. */
      headingBelow: 'Undir væntanlegu tímakaupi',
      headingAbove: 'Yfir væntanlegu tímakaupi',
      /**
       * ⚠️ The TRUE totals, and the sentence that makes a capped list honest —
       * without it a reader takes the table's length for the finding. Written as
       * a noun phrase with a colon rather than "24 starfsmenn víkja …" so it
       * needs no singular/plural agreement at 1 and 21.
       */
      counts: (threshold: string, below: string, above: string) =>
        `Starfsmenn sem víkja ${threshold} staðalvik eða meira frá línunni: ${below} niður, ${above} upp.`,
      /**
       * ⚠️ **The definition, and it is load-bearing.** An ábending IS one of the
       * most extreme few per direction — not "an employee over the threshold, of
       * whom some are shown". `counts` above states the pool this was drawn from;
       * this sentence says what was drawn. Without it a reader adds the two
       * figures up and wonders where the rest went.
       *
       * Printed unconditionally: on a company with three below and two above it
       * is still true, and a conditional sentence would make the section's
       * meaning depend on the company's size.
       */
      listRule: 'Ábendingar eru gerðar um þá sem víkja mest í hvora átt.',
      /**
       * ⚠️ CONTEXT, never a cut-off — nothing was filtered on this number. It is
       * here because `|t| ≥ 2` is blind to headcount: screening 10.000 people
       * throws up more extremes than screening 120, so without this line a long
       * list on a large workforce reads as a finding when it may be arithmetic.
       */
      chanceNote: (spreads: string) =>
        `Hjá fyrirtæki af þessari stærð fer sjaldnast nokkur starfsmaður yfir ${spreads} staðalvik frá línunni af tilviljun einni.`,
    },
    /**
     * ── Pay-component split by gender ────────────────────────────────────────
     *
     * ⚠️ `Aukagreiðslur`, NOT `hlunnindi`. The template's own computed columns
     * are P "Viðbótarlaun" (`=SUM(J:L)`) and Q "Aukagreiðslur" (`=SUM(M:O)`), so
     * that is the submitter-facing vocabulary. "Hlunnindi" had crept into the
     * formula docs and was corrected out 2026-08-20.
     *
     * ⚠️ Since template 2.0, `Samtals` here is NOT regluleg laun: aukagreiðslur
     * are excluded from that and from reglulegt tímakaup. The two numbers sit on
     * the same page, so the description has to say which is which — a reader who
     * assumes this table adds up to the headline rate will not be able to make
     * the figures reconcile.
     */
    components: {
      heading: 'Viðbótarlaun og aukagreiðslur',
      description:
        'Meðaltal viðbótarlauna og aukagreiðslna á mánuði, eftir kyni. Krónur á mánuði — ekki tímakaup, og ekki deilt með greiddum stundum. Aukagreiðslur (tilfallandi greiðslur) teljast ekki með í reglulegum launum og hafa því ekki áhrif á reglulegt tímakaup.',
      genderHeader: 'Kyn',
      additionalHeader: 'Viðbótarlaun',
      bonusHeader: 'Aukagreiðslur',
      totalHeader: 'Samtals',
      male: 'Karl',
      female: 'Kona',
      neutral: 'Kynsegin',
      overall: 'Allir',
      /**
       * The screenshot's "Launamunur kynjanna" row. This is the ÓLEIÐRÉTTI
       * gap per component — a plain difference of means, with no Oaxaca
       * decomposition and no compliance role.
       */
      gapRow: 'Óleiðréttur launamunur',
      gapHint:
        'Hlutfallslegur munur á meðaltali karla og kvenna fyrir hvern lið. Ekki leiðrétt fyrir starfsmatsstigum og ekki borið við viðmið.',
      empty: 'Engar viðbótarlaunagreiðslur skráðar',
    },
    remedyDeadlineLabel: 'Frestur til úrbóta',
    remedyDeadlinePlaceholder: 'Valin dagsetning fyrir úrbótafrest',
  },
  timeline: {
    today: 'Í dag',
    yesterday: 'Í gær',
    company: 'Fyrirtæki',
    employee: 'Starfsmaður',
    // A system-written note. Its own verb, because "skráir skilaboð" reads as a
    // person sending something; the system is remarking on the record.
    system: 'Kerfið',
    makesComment: 'gerir athugasemd',
    /**
     * ⚠️ Four entries keyed by report type, because the two types are not the
     * same kind of thing and one noun cannot cover both.
     *
     * A jafnréttisáætlun is a document the company writes and uploads — it is
     * narrative, there is nothing to compute from it, and calling it a
     * "skýrsla" in the timeline contradicts every other label around it
     * (`typeLabels.EQUALITY` is "Jafnréttisáætlun", the auto-review reason says
     * "Jafnréttisáætlanir eru ekki metnar sjálfvirkt"). A skýrslugjöf is a
     * dataset the company files and the system scores.
     *
     * Indexed through `forReportType` in `timelineHelpers`, which falls back to
     * SALARY — the wording all four of these carried before they were split, so
     * an entry with no type in scope reads exactly as it did.
     */
    reportSubmitted: {
      EQUALITY: 'Skjal innsent',
      SALARY: 'Skýrsla innsend',
    },
    assigned: 'Úthlutað',
    unassigned: 'tekur sig af málinu',
    superseded: 'Útrunnið',
    registersMessage: 'skráir skilaboð',
    submitsReport: {
      EQUALITY: 'sendir inn skjal',
      SALARY: 'sendir inn skýrslu',
    },
    claimsCase: 'merkir sér málið',
    assignedOther: 'merkti',
    assignedOtherSuffix: 'á málið',
    unassignedOther: 'tók',
    unassignedOtherSuffix: 'af málinu',
    movesToStatus: 'færir mál í stöðuna:',
    // Keeps the verb: the renderer prints the actor's name first, so this has to
    // continue that sentence ("Anna gerði breytingar á skjali"), not stand alone.
    edited: {
      EQUALITY: 'gerði breytingar á skjali',
      SALARY: 'gerði breytingar á skýrslu',
    },
    // Retired event types — nothing emits these any more, but rows logged
    // before communication status became silent still render in the timeline.
    communicationOpened: 'opnaði á samskipti við innsendanda',
    communicationClosed: 'lokaði á samskipti við innsendanda',
    // ⚠️ Two wordings per event, and both are needed.
    //
    // The renderer prints the actor's name and then the label, so a label has
    // to be a VERB PHRASE that continues the sentence — "Gervimaður Færeyjar
    // bjó til aðgangslykil". Several of these were noun phrases, which read as
    // two glued-together fragments: "Gervimaður Færeyjar Aðgangslykill búinn
    // til".
    //
    // But the actor is genuinely absent on some of these rows, so a verb
    // phrase alone would have no subject. A key issued by a company itself
    // through island.is records no `doe_user` (see `resolveIssuer`), and the
    // annual register import deactivates companies with no actor at all. Those
    // rows get the `NoActor` passive form instead.
    //
    // The `NoActor` forms name the company instead, in the `{company}` slot —
    // it is bolded on render, so an actorless row still opens with a bold
    // subject like every other entry in the feed rather than starting mid-air.
    // A missing name drops the placeholder and the space before it, which is
    // why the slot sits where the sentence still reads without it.
    companyCreated: 'skráði fyrirtækið',
    companyCreatedNoActor: 'Fyrirtæki {company} skráð',
    finesStarted: 'hefur hafið dagsektarferli',
    finesStopped: 'hefur stöðvað dagsektarferli',
    apiKeyIssued: 'bjó til aðgangslykil',
    apiKeyRevoked: 'afturkallaði aðgangslykil',
    // These two attribute the action to the COMPANY, which is sound rather
    // than a guess: `resolveIssuer` throws if an ADMIN-issued key carries no
    // actor, so an actorless key event can only have come from the island.is
    // self-service path — someone acting for the company.
    apiKeyIssuedNoActor: 'Fyrirtæki {company} bjó til aðgangslykil',
    apiKeyRevokedNoActor: 'Fyrirtæki {company} afturkallaði aðgangslykil',
    // A delegation is granted and normally withdrawn by the company itself on
    // the self-service web, so the no-actor wording is the usual one; the event
    // body names the provider.
    partnerDelegationGranted: 'veitti þjónustuaðila umboð',
    partnerDelegationGrantedNoActor:
      'Fyrirtæki {company} veitti þjónustuaðila umboð',
    partnerDelegationRevoked: 'afturkallaði umboð þjónustuaðila',
    partnerDelegationRevokedNoActor:
      'Fyrirtæki {company} afturkallaði umboð þjónustuaðila',
    // The event stores the key's public id, which is a correlation handle and
    // not something to read: printing it put half a credential on screen for
    // no gain. It is used to look the key up instead, and these render what an
    // admin actually wants to know about it.
    apiKeyExpiresPrefix: 'Gildir til',
    apiKeyNoExpiry: 'Ótímabundinn',
    apiKeyRevokedReasonPrefix: 'Ástæða:',
    // Company register lifecycle. Distinct from `movesToStatus` below, which is
    // a REPORT moving through review — company events reuse the same
    // STATUS_CHANGED type but mean something else entirely, and rendering them
    // with the report wording produced "færir mál í stöðuna:" followed by
    // nothing, because ACTIVE/INACTIVE are not report statuses.
    companyActivated: 'virkjaði fyrirtækið í skrá',
    companyActivatedNoActor: 'Fyrirtæki {company} virkjað í skrá',
    companyDeactivated: 'gerði fyrirtækið óvirkt í skrá',
    companyDeactivatedNoActor: 'Fyrirtæki {company} gert óvirkt í skrá',
    companyQuarantined: 'hefur sett fyrirtækið í var',
    companyUnquarantined: 'hefur tekið fyrirtækið úr vari',
    reminderSentEquality: 'Áminning send um skil jafnréttisáætlunar',
    reminderSentSalary: 'Áminning send um skil jafnlaunaskýrslu',
    reminderNoEmailEquality:
      'Reyndi að senda áminningu um jafnréttisáætlun en ekkert netfang fannst',
    reminderNoEmailSalary:
      'Reyndi að senda áminningu um jafnlaunaskýrslu en ekkert netfang fannst',
    reminderUndeliveredEquality:
      'Áminning um skil jafnréttisáætlunar komst ekki í pósthólf á island.is',
    reminderUndeliveredSalary:
      'Áminning um skil jafnlaunaskýrslu komst ekki í pósthólf á island.is',
    // Not "komst ekki": One may have sent it. Worded as what was known when
    // it was sent, not as a to-do: the entry stays after a person checks.
    reminderUnconfirmedEquality:
      'Ekki tókst við sendingu að staðfesta að áminning um skil jafnréttisáætlunar hefði borist í pósthólf á island.is',
    reminderUnconfirmedSalary:
      'Ekki tókst við sendingu að staðfesta að áminning um skil jafnlaunaskýrslu hefði borist í pósthólf á island.is',
    // A report's notices, logged by the notice outbox. The headline names the
    // notice with Tilkynningar's own labels (noticeIssuesText.noticeKindLabels,
    // per report type) and then the channel; a failure's reason is the
    // entry's body. No actor: the system sends them.
    //
    // The labels below are only for an entry whose report has been deleted,
    // so its type is unknown. Same noun-phrase shape as Tilkynningar's.
    reportNoticeKindNoType: {
      REPORT_SUBMITTED: 'Móttaka skýrslu',
      REPORT_APPROVED: 'Samþykki skýrslu',
      REPORT_DENIED: 'Synjun skýrslu',
    },
    reportNoticeSentMailbox: '{notice}: tilkynning send í pósthólf á island.is',
    reportNoticeSentEmail: '{notice}: tilkynning send í tölvupósti',
    reportNoticeFailed: '{notice}: tilkynning komst ekki til skila',
    // The email that tells a report's contact about a reviewer's comment.
    // The report's type is the entry's body, in sharedText.typeLabels' words
    // so the timeline names it as the Skýrslur tab on the same page does.
    commentNotificationSent: 'sendi athugasemd og tilkynningu í tölvupósti',
    commentNotificationSentNoActor:
      'Tilkynning um athugasemd send í tölvupósti',
    commentNotificationFailed:
      'sendi athugasemd en tilkynning í tölvupósti komst ekki til skila',
    commentNotificationFailedNoActor:
      'Tilkynning um athugasemd komst ekki til skila',
    commentNotificationSkipped:
      'sendi athugasemd en engin tilkynning fór út: ekkert netfang á skýrslunni',
    commentNotificationSkippedNoActor:
      'Tilkynning um athugasemd ekki send: ekkert netfang á skýrslunni',
    // Admin-authored messages. Every outcome is recorded, and the
    // non-deliveries are worded as such: an entry that read "sendi skilaboð"
    // for a message that never arrived is worse than no entry at all. The
    // channel (pósthólf or tölvupóstur) is in each entry's detail, after the
    // subject, since one message reaches some companies each way.
    customEmailSent: 'sendi skilaboð',
    customEmailSentNoActor: 'Skilaboð send á fyrirtæki {company}',
    customEmailFailed: 'sendi skilaboð sem komust ekki til skila',
    customEmailFailedNoActor:
      'Skilaboð til fyrirtækis {company} komust ekki til skila',
    customEmailSkipped: 'sendi skilaboð sem voru ekki send',
    customEmailSkippedNoActor:
      'Skilaboð til fyrirtækis {company} voru ekki send',
    // Not "komust ekki": One may have sent it, and a resend would duplicate it.
    customEmailUnconfirmed:
      'sendi skilaboð í pósthólf á island.is en ekki tókst að staðfesta að þau bærust',
    customEmailUnconfirmedNoActor:
      'Ekki tókst að staðfesta að skilaboð til fyrirtækis {company} bærust í pósthólf á island.is',
    customEmailSubject: 'Efni',
    customEmailShow: 'Sjá skilaboð',
    customEmailHide: 'Fela skilaboð',
    customEmailLoading: 'Sæki skilaboð…',
    customEmailError: 'Ekki tókst að sækja skilaboðin',
    customEmailAttachments: 'Viðhengi',
    customEmailCopyTo: 'Afrit sent á',
    reminderTierSixMonths: 'Sex mánaða áminning',
    reminderTierTwoMonths: 'Tveggja mánaða áminning',
    reminderTierTwoWeeks: 'Tveggja vikna áminning',
    reminderTierDue: 'Áminning á skiladegi',
    reminderDueDatePrefix: 'skiladagur',
    // Manual due-date change. {from} and {to} are filled with dd.mm.yyyy; the
    // "set" wording is for a company that had no date before.
    dueDateChanged: {
      EQUALITY: 'breytti skiladegi jafnréttisáætlunar úr {from} í {to}',
      SALARY: 'breytti skiladegi skýrslu úr {from} í {to}',
    },
    dueDateChangedNoActor: {
      EQUALITY: 'Skiladegi jafnréttisáætlunar breytt úr {from} í {to}',
      SALARY: 'Skiladegi skýrslu breytt úr {from} í {to}',
    },
    dueDateSet: {
      EQUALITY: 'setti skiladag jafnréttisáætlunar á {to}',
      SALARY: 'setti skiladag skýrslu á {to}',
    },
    dueDateSetNoActor: {
      EQUALITY: 'Skiladagur jafnréttisáætlunar settur á {to}',
      SALARY: 'Skiladagur skýrslu settur á {to}',
    },
    // Manual sector change. {from} and {to} are filled with the plural filter
    // labels; quoted so they stay in the nominative after úr/í.
    sectorChanged: 'breytti rekstrarformi úr „{from}“ í „{to}“',
    sectorChangedNoActor: 'Rekstrarformi breytt úr „{from}“ í „{to}“',
    // ⚠️ The renderer bolds the FIRST and LAST word of these two headlines
    // (see `timelineEntryText`), so the actor has to open the sentence and the
    // status word has to close it. Keep that shape when rewording.
    //
    // The EQUALITY variant of `systemAutoReviewApprove` is unreachable today —
    // `ReportAutoReviewService.evaluate` abstains on everything that is not
    // SALARY, so an equality report only ever produces the needs-review verdict.
    // Spelled out anyway so the pair stays exhaustive rather than half-typed.
    systemAutoReviewApprove: {
      EQUALITY: 'Kerfið myndi samþykkja skjalið sjálfvirkt',
      SALARY: 'Kerfið myndi samþykkja skýrsluna sjálfvirkt',
    },
    systemAutoReviewNeedsReview: {
      EQUALITY: 'Kerfið myndi senda skjalið í yfirferð',
      SALARY: 'Kerfið myndi senda skýrsluna í yfirferð',
    },
  },
  salaryStatsLoadError: 'Villa við að hlaða tölfræðigögn fyrir skýrslu',
  salaryStatsLoadErrorMessage:
    'Vinsamlegast reyndu aftur síðar eða hafðu samband við kerfisstjóra ef vandamálið heldur áfram.',
  loadError: 'Villa kom upp við að hlaða skýrslu',
  loadSidebarError: 'Villa kom upp við að hlaða hliðarstiku',
}

export const companiesText = {
  heading: 'Fyrirtæki',
  heroDescription:
    'Hér eru skráð fyrirtæki í kerfinu. Hægt er að leita að fyrirtækjum, sía eftir stærð og skoða stöðu jafnréttismála.',
  newButton: 'Nýtt fyrirtæki',
  filterHeading: 'Leit og síun',
  filterPlaceholder: 'Sláðu inn leitarorð',
  // Accordion card headings — each groups several select filters.
  cardCompany: 'Fyrirtæki',
  cardStatus: 'Staða',
  cardLocation: 'Staðsetning',
  avgEmployeeCount: 'Meðalfjöldi starfsmanna',
  avgEmployeeCountPlaceholder: 'Veldu stærð',
  validPeriod: 'Gildistími',
  validPeriodPlaceholder: 'Veldu gildistíma',
  statusPlaceholder: 'Veldu stöðu',
  showDailyFines: 'Aðeins dagsektir í gangi',
  dailyFines: 'Dagsektir',
  overdue: 'Skiladagur',
  overdueTag: 'Skiladagur liðinn',
  quarantine: 'Í var',
  // The two obligation columns. The column header carries the noun, so the
  // cell only has to carry the state — "Vantar" under "Jafnréttisáætlun" reads
  // as the full sentence. The FILTER keeps the spelled-out labels
  // (REPORT_STATUS_LABEL) because a filter chip has no header above it.
  equalityColumn: 'Jafnréttisáætlun',
  salaryColumn: 'Skýrslugjöf',
  obligationNotRequired: 'Á ekki við',
  obligationMissing: 'Vantar',
  obligationActionPlanMissing: 'Vantar úrbótaáætlun',
  obligationCovered: 'Í gildi',
  // Register status, moved off the row and onto an icon.
  companyInactive: 'Fyrirtæki er ekki í skrá',
  // Each narrows the list to only those companies.
  showInactive: 'Aðeins óvirk',
  showQuarantined: 'Aðeins í vari',
  obligation: 'Skilaskylda',
  obligationPlaceholder: 'Veldu skilaskyldu',
  equalityRequired: 'Jafnréttisáætlun skylda',
  salaryRequired: 'Skýrslugjöf skylda',
  equalityNotRequired: 'Jafnréttisáætlun EKKI skylda',
  salaryNotRequired: 'Skýrslugjöf EKKI skylda',
  validEqualityReport: 'Gild jafnréttisáætlun',
  validActionPlan: 'Gild úrbótaáætlun',
  validSalaryReport: 'Gild skýrslugjöf',
  // The active-filter summary above the table.
  activeFilters: 'Virkar síur',
  activeFilterQuery: 'Leit',
  clearAllFilters: 'Hreinsa allt',
  removeFilter: 'Fjarlægja síu',
  // Detail-header wording. The list can say a bare "Vantar" because the column
  // header names the obligation; the header has no such context, so each tag
  // has to name its own subject.
  equalityCovered: 'Jafnréttisáætlun í gildi',
  salaryCovered: 'Skýrslugjöf í gildi',
  notLegallyObliged: 'Ekki lagaskylt',
  // ⚠️ Distinct from `notLegallyObliged` on purpose. An UNKNOWN size means
  // nobody has classified the company yet, so "ekki lagaskylt" would assert a
  // verdict the register has not reached.
  unclassifiedSize: 'Stærð óflokkuð',
  location: 'Staður',
  region: 'Landshluti',
  regionPlaceholder: 'Veldu landshluta',
  postcode: 'Póstnúmer',
  postcodePlaceholder: 'Veldu póstnúmer',
  filterNoResults: 'Ekkert fannst',
  isatCategory: 'ÍSAT-flokkur',
  isatCategoryPlaceholder: 'Leita að ÍSAT-flokki',
  isatCategoryNoResults: 'Engir flokkar fundust',
  isatSection: 'ÍSAT-bálkur',
  isatSectionPlaceholder: 'Veldu bálk',
  isatSectionNoResults: 'Engir bálkar fundust',
  // Values are Fyrirtæki / Ráðuneyti / Ríkisaðilar / Sveitarfélög. RSK's own
  // rekstrarform (ehf., ohf., …) is a different vocabulary under the same word
  // — it is the read-only legal form this classification is *derived* from, and
  // the detail view shows it beneath this field. See `sectorLegalFormHint`.
  sector: 'Rekstrarform',
  sectorPlaceholder: 'Veldu rekstrarform',
  resultsText: 'fyrirtæki fundust',
  noData: 'Engin fyrirtæki skráð',
  expandedRow: {
    salaryRequired: 'Skýrslugjöf skylda',
    equalityRequired: 'Jafnréttisáætlun skylda',
    validUntilPrefix: 'Gildir til:',
    avgEmployees: 'Meðalfjöldi starfsmanna',
    contactPerson: 'Tengiliður',
    contactEmail: 'Netfang tengiliðar',
    viewReport: 'Opna skýrslu',
    equalityDueAt: 'Næstu skil jafnréttisáætlunar',
    salaryDueAt: 'Næstu skil skýrslu',
  },
  createModal: {
    title: 'Skrá nýtt fyrirtæki',
    kennitalaEyebrow: 'Kennitala fyrirtækis',
    kennitalaPlaceholder: '000000-0000',
    lookupButton: 'Fletta upp',
    notFoundTitle: 'Fyrirtæki fannst ekki',
    notFoundError: 'Fyrirtæki fannst ekki í fyrirtækjaskrá RSK',
    lookupErrorTitle: 'Villa við uppflettingu',
    lookupError:
      'Ekki tókst að sækja gögn frá fyrirtækjaskrá RSK. Reyndu aftur síðar.',
    activeTitle: 'Fyrirtæki er virkt',
    activeMessage: 'Fyrirtæki er virkt í fyrirtækjaskrá RSK',
    inactiveTitle: 'Fyrirtæki er ekki virkt',
    inactiveFallbackReason: 'Fyrirtæki er ekki virkt í fyrirtækjaskrá RSK',
    nameLabel: 'Nafn fyrirtækis',
    addressLabel: 'Heimilisfang',
    postcodeLabel: 'Póstnúmer',
    isatCategoryLabel: 'ÍSAT-flokkur',
    sectorLabel: 'Rekstrarform',
    // Shown under the sector field when RSK's rekstrarform is one we do not map
    // yet, so the admin sees it here rather than after the company exists.
    sectorUnknownHint:
      'Ekki tókst að flokka rekstrarform sjálfvirkt. Hægt er að skrá það handvirkt eftir að fyrirtækið hefur verið stofnað.',
    emptyValue: '—',
    employeeCountLabel: 'Meðalfjöldi starfsmanna',
    submit: 'Skrá fyrirtæki',
    successToast: 'Fyrirtæki skráð',
    errorToast: 'Villa við skráningu fyrirtækis',
  },
  importModal: {
    title: 'Flytja inn fyrirtækjaskrá',
    description:
      'Veldu Excel-skrá (.xlsx) með árlegri fyrirtækjaskrá. Skráin er staðreyndaruppspretta — fyrirtæki eru stofnuð, uppfærð eða merkt óþekkt eftir innihaldi hennar.',
    button: 'Flytja inn skrá',
    chooseFile: 'Velja skrá',
    reading: 'Les skrá…',
    yearLabel: 'Tekjuár',
    noChanges: 'Engar breytingar fundust í skránni.',
    noticeCount: 'athugasemd(ir)',
    confirm: 'Staðfesta innflutning',
    cancel: 'Hætta við',
    close: 'Loka',
    chooseAnother: 'Velja aðra skrá',
    successToast: 'Innflutningur staðfestur',
    errorToast: 'Villa við innflutning',
    committedBanner: 'Innflutningur staðfestur',
    sections: {
      created: 'Ný fyrirtæki',
      updated: 'Uppfærð',
      reactivated: 'Endurvirkjuð',
      deactivated: 'Óvirkjuð (vantar í skrá)',
      unchanged: 'Óbreytt',
      invalid: 'Ógildar línur',
    },
    rowPrefix: 'Lína',
  },
  sendEmail: {
    // Both entry points, list and detail, open the same modal. "Skilaboð", not
    // "tölvupóstur": the admin chooses whether they go to the island.is mailbox
    // or by email.
    listButton: 'Senda skilaboð',
    detailButton: 'Senda skilaboð',
    title: 'Senda skilaboð',

    // Channel — chosen by the admin for the whole message, never switched per
    // company behind her back.
    channelLabel: 'Sendingarrás',
    channelMailbox: 'Stafrænt pósthólf',
    channelEmail: 'Tölvupóstur',
    channelMailboxHint: 'Á island.is eftir kennitölu',
    channelEmailHint: 'Á skráð netfang fyrirtækis',
    channelSingleEmailHint: 'Á valin netföng',

    // Report type — decides the case template the message is filed under in One.
    reportTypeLabel: 'Varðar',
    reportTypeSalary: 'Jafnlaunaskýrslu',
    reportTypeEquality: 'Jafnréttisáætlun',
    reportTypeHint:
      'Skilaboð í pósthólf vistast í One undir málasniðmáti þessarar tegundar.',
    footerSummary: (count: number, channel: string) =>
      `${count} ${count % 10 === 1 && count % 100 !== 11 ? 'viðtakandi' : 'viðtakendur'} · ${channel}`,

    // Recipients — pre-selected from the register's filter, editable here.
    recipientsLabel: 'Viðtakendur',
    recipientsSearch: 'Leita eftir nafni eða kennitölu',
    recipientsSearchEmpty: 'Ekkert fyrirtæki passar við leitina',
    recipientsNone:
      'Engin fyrirtæki valin. Leitaðu að fyrirtæki til að bæta því við.',
    recipientsLoading: 'Sæki fyrirtæki…',
    recipientsError: 'Ekki tókst að sækja fyrirtækin',
    removeCompany: 'Fjarlægja',
    addCompany: 'Bæta við',
    selectedCompanies: 'Í viðtakendalista',
    otherCompanies: 'Önnur fyrirtæki',
    flagNoEmail: 'Ekkert netfang',
    mailboxDisabled:
      'Ekki er hægt að senda í stafrænt pósthólf fyrir þetta val.',
    tooManyCompanies: 'Veldu að hámarki 5.000 fyrirtæki.',
    flagQuarantined: 'Í vari',
    // Shown before she continues, so nobody finds out from the confirmation
    // step. Leads with who gets the message; the rest is the exception.
    reachableTitle: (reachable: number) =>
      reachable % 10 === 1 && reachable % 100 !== 11
        ? `${reachable} fyrirtæki fær skilaboðin`
        : `${reachable} fyrirtæki fá skilaboðin`,
    skippedSummary: (count: number) => `${count} verður sleppt`,

    // Step 1 — compose
    stepComposeHeading: 'Efni',
    subjectLabel: 'Efni',
    bodyLabel: 'Skilaboð',
    recipientEmailsLabel: 'Netföng viðtakenda',
    recipientEmailsHint:
      'Netfang fyrirtækisins er forskráð. Ýttu á bil eða Enter til að bæta við fleiri netföngum — hvert þeirra fær sinn eigin póst og sér ekki hin.',
    recipientEmailsFull: 'Hámarksfjölda netfanga er náð',
    recipientEmailInvalid: 'Sláðu inn gilt netfang',
    removeRecipient: 'Fjarlægja netfangið',
    copyToLabel: 'Falið afrit (BCC)',
    copyToHint:
      'Eitt afrit af póstinum er sent á þetta netfang, óháð fjölda viðtakenda. Viðtakendur sjá það ekki.',
    copyToInvalid: 'Sláðu inn gilt netfang eða skildu reitinn eftir auðan',
    attachmentsLabel: 'Viðhengi',
    addAttachment: 'Bæta við viðhengi',
    removeAttachment: 'Fjarlægja',
    attachmentUploading: 'Hleð upp…',
    attachmentLimits: 'Aðeins PDF-skjöl, að hámarki 5 viðhengi, samtals 5 MB.',
    attachmentTooManyError: 'Að hámarki er hægt að hengja við 5 skrár',
    attachmentTooLargeError: 'Viðhengi mega samtals ekki vera stærri en 5 MB',
    attachmentTypeError: 'Aðeins PDF-skjöl eru leyfð sem viðhengi',
    attachmentUploadError: 'Ekki tókst að hlaða upp viðhengi',
    continue: 'Halda áfram',

    // Step 2 — confirm
    stepPreviewHeading: 'Yfirlit',
    recipientsHeading: 'Viðtakendur',
    // Split by channel: the mailbox reaches companies by kennitala, so a company
    // with no address on file still gets the message there.
    recipientsMailboxHeading: 'Í stafrænt pósthólf á island.is',
    recipientsEmailHeading: 'Í tölvupósti',
    showRecipients: 'Sýna netföng',
    hideRecipients: 'Fela netföng',
    // The gap between the button count and this one is deliberate and explained
    // by the skipped list below it.
    skippedHeading: 'Ekki sent',
    skippedNoEmail: 'Ekkert netfang skráð',
    skippedQuarantined: 'Fyrirtæki í vari',
    noEmailPlaceholder: '—',
    previewHeading: 'Forskoðun',
    previewSubjectLabel: 'Efni',
    previewCopyToLabel: 'Afrit sent á',
    previewLoading: 'Sæki viðtakendur…',
    previewError: 'Ekki tókst að sækja viðtakendur',
    previewMessage:
      'Vinsamlegast farðu vel yfir skilaboðin og viðtakendur áður en þú sendir.',
    noRecipients: 'Engin fyrirtæki fundust sem hægt er að senda á',
    back: 'Til baka',
    send: 'Senda',
    cancel: 'Hætta við',

    // "Sett í sendingu", not "Sent": the API returns before anything is
    // delivered, and per-recipient outcomes land on the company timelines.
    successToast: 'Skilaboð sett í sendingu',
    errorToast: 'Villa við að senda skilaboð',
    // Counts per channel, on the send button, the summary and the toast.
    channelSummary: (mailbox: number, email: number) =>
      [
        mailbox ? `${mailbox} í stafrænt pósthólf` : null,
        email ? `${email} í tölvupósti` : null,
      ]
        .filter(Boolean)
        .join(', ') || '0',
  },
  detailView: {
    heading: 'Upplýsingar um fyrirtæki',
    tabInfo: 'Upplýsingar',
    tabReports: 'Innsendingar',
    tabApiKeys: 'Aðgangslyklar',
    tabLegacy: 'Eldri gögn',
    tabsLabel: 'Fyrirtækjaflippar',
    timelineHeading: 'Saga fyrirtækis',
    employeeCountHistory: {
      heading: 'Starfsmannafjöldasaga',
      description:
        'Meðalfjöldi starfsmanna eins og fyrirtækið gaf hann upp við hverja skýrslugjöf, nýjasta fyrst. Samstæðuskýrslur þar sem fyrirtækið er dótturfélag eru ekki taldar með, því þar er gefinn upp fjöldi allrar samstæðunnar.',
      submittedAt: 'Dags. skýrslugjafar',
      report: 'Skýrsla',
      status: 'Staða',
      size: 'Stærðarflokkur',
      neutral: 'Hlutlaus skráning',
      total: 'Samtals',
      loadError: 'Villa við að sækja starfsmannafjöldasögu',
    },
    sidebarTitle: 'Staða fyrirtækis',
    statusLabel: 'Staða',
    finesButton: 'Hefja dagsektarferli',
    finesStopButton: 'Stöðva dagsektarferli',
    noReports: 'Engar skýrslur skráðar',
    reportsLoadError: 'Villa við að hlaða skýrslur',
    noCompany: 'Fyrirtæki fannst ekki',
    finesStartedToast: 'Dagsektarferli hafið',
    finesStoppedToast: 'Dagsektarferli stöðvað',
    finesErrorToast: 'Villa við að uppfæra dagsektir',
    quarantineButton: 'Setja í var',
    quarantineStopButton: 'Taka úr vari',
    quarantinedToast: 'Fyrirtæki sett í var',
    unquarantinedToast: 'Fyrirtæki tekið úr vari',
    quarantineErrorToast: 'Villa við að uppfæra stöðu fyrirtækis',
    quarantinedAlert: 'Fyrirtækið er í vari',
    quarantinedReasonAlertMessage: 'Fyrirtækið hefur verið sett í var vegna: ',
    finesAlert: 'Fyrirtækið er í dagsektarferli',
    finesAlertReasonAlertMessage:
      'Fyrirtækið hefur verið sett í dagsektarferli vegna: ',

    // "í skrá" is load-bearing: `sidebarTitle` above already claims the word
    // "staða" for the compliance tag (reportStatus), and these two answer
    // different questions. An admin must not read this field as "the company is
    // in order".
    registerStatusLabel: 'Staða í skrá',
    registerStatusEditButton: 'Breyta',
    registerStatusSaveButton: 'Vista',
    registerStatusCancelButton: 'Hætta',
    registerStatusPlaceholder: 'Veldu stöðu í skrá',
    registerStatusReasonLabel: 'Skýring (valkvæð)',
    registerStatusReasonPlaceholder: 'T.d. gjaldþrot eða samruni',
    registerStatusActivatedToast: 'Fyrirtæki virkjað í skrá',
    registerStatusDeactivatedToast: 'Fyrirtæki gert óvirkt í skrá',
    registerStatusErrorToast: 'Villa við að uppfæra stöðu í skrá',
    registerStatusInactiveHint:
      'Fyrirtækið er ekki í gildandi fyrirtækjaskrá Jafnréttisstofu. Skýringin er skráð í sögu fyrirtækisins.',

    // sectorLegalFormHint renders directly under the editable field, which now
    // carries the same word. They are not the same thing: the field holds our
    // four-way classification, the hint holds RSK's raw legal form (ehf., ohf.,
    // …) that it is derived from. Its "úr fyrirtækjaskrá RSK" qualifier is the
    // only thing telling an admin which is which — do not shorten it away.
    sectorLabel: 'Rekstrarform',
    sectorEditButton: 'Breyta',
    sectorSaveButton: 'Vista',
    sectorCancelButton: 'Hætta',
    sectorPlaceholder: 'Veldu rekstrarform',
    sectorSavedToast: 'Rekstrarform uppfært',
    sectorErrorToast: 'Villa við að uppfæra rekstrarform',
    sectorOverrideHint: 'Skráð handvirkt af umsjónarmanni',
    sectorLegalFormHint: 'Rekstrarform úr fyrirtækjaskrá RSK: ',
    sectorUnknownHint:
      'Ekki hefur verið unnt að flokka fyrirtækið sjálfvirkt. Veldu rekstrarform handvirkt.',

    emailLabel: 'Netfang',
    emailPlaceholder: 'netfang@fyrirtaeki.is',
    emailEditButton: 'Breyta',
    emailSaveButton: 'Vista',
    emailCancelButton: 'Hætta við',
    emailSavedToast: 'Netfang uppfært',
    emailErrorToast: 'Villa við að uppfæra netfang',

    dueDateEditButton: 'Breyta',
    dueDateEditEquality: 'Breyta skiladegi jafnréttisáætlunar',
    dueDateEditSalary: 'Breyta skiladegi skýrslu',
    dueDatePlaceholder: 'Veldu dagsetningu',
    dueDateReasonLabel: 'Skýring (valkvæð)',
    dueDateReasonPlaceholder: 'T.d. veittur frestur',
    dueDateSaveButton: 'Vista',
    dueDateCancelButton: 'Hætta við',
    dueDateSavedToast: 'Skiladagur uppfærður',
    dueDateErrorToast: 'Villa við að uppfæra skiladag',

    // The retired SharePoint register ("Adda eftirlit Gagnasafn"), archived
    // verbatim on `legacy_report`. Labels are the sheet's own column headings
    // rather than our domain words, because the tab answers "what did the old
    // list say about this company" — an admin cross-checking it has the sheet's
    // vocabulary in mind, not ours.
    legacy: {
      heading: 'Skráning í eldri gagnagrunni',
      intro:
        'Gögnin hér að neðan koma óbreytt úr eldri gagnagrunni Jafnréttisstofu og eru einungis til upplýsingar — þau eru ekki uppfærð héðan.',
      empty: 'Fyrirtækið var ekki skráð í eldri gagnagrunni',
      loadError: 'Villa við að hlaða eldri gögn',
      rowHeading: 'Færsla',
      unknown: '—',

      sectionCertification: 'Vottun',
      sectionValidity: 'Gildistími og staða',
      sectionEmployees: 'Starfsmenn',
      sectionSize: 'Stærðarflokkun',
      sectionContact: 'Tengiliður og athugasemdir',
      sectionSource: 'Upprunafærsla',

      certificationType: 'Jafnlaunavottun/staðfesting',
      certifier: 'Vottunaraðili',
      caseNumber: 'Málsnúmer',
      equalityCaseNumber: 'Jafnréttisáætlun – málsnúmer',
      round: 'Númer hrings',
      certifiedAt: 'Dags. staðfestingar/vottunar',

      salaryValidUntil: 'Gildistími vottunar/staðfestingar',
      equalityValidUntil: 'Gildistími jafnréttisáætlunar',
      validity: 'Í gildi',
      legacyStatus: 'Staða',
      changeType: 'Breyting',

      employeeCount: 'Starfsmannafjöldi',
      maleCount: 'Fjöldi kk',
      femaleCount: 'Fjöldi kvk',
      neutralCount: 'Hlutlaus skráning kyns',
      topManagerGender: 'Kyn æðsta stjórnanda',
      genderPayGap: 'Kynb. launamunur',
      incomeYear: 'Tekjuár',

      sizeCategoryNew: 'Nýr stærðarflokkur',
      sizeCategoryOld: 'Stærðarflokkur',

      contactName: 'Tengiliður',
      notes: 'Breytingar / áður flokkað',
      reminderSent6Months: 'Áminning send (6 mánuðir)',
      reminderSent2Weeks: 'Áminning send (2 vikur)',

      nationalId: 'Kennitala í eldri skrá',
      legacyCreatedAt: 'Stofnað í eldri skrá',
      legacyModifiedAt: 'Síðast breytt í eldri skrá',
    },

    apiKeys: {
      heading: 'Aðgangslyklar',
      intro:
        'Aðgangslyklar leyfa hugbúnaði fyrirtækisins að skila skýrslum sjálfvirkt. Fyrirtæki býr yfirleitt til sinn eigin lykil í umsókn á island.is — þessi síða er til vara, til dæmis ef lykill hefur týnst og engin umsókn er opin.',
      issueButton: 'Búa til nýjan lykil',
      empty: 'Engir aðgangslyklar skráðir',
      loadError: 'Villa við að hlaða aðgangslykla',

      // Column headings
      colLabel: 'Heiti',
      colKeyId: 'Lyklanúmer',
      colCreated: 'Búinn til',
      colCreatedBy: 'Búinn til af',
      colLastUsed: 'Síðast notaður',
      colStatus: 'Staða',
      colActions: '',

      statusActive: 'Í gildi',
      statusRevoked: 'Afturkallaður',
      statusExpired: 'Útrunninn',
      // A key from before access became all or nothing, without every scope.
      narrowTag: 'Takmarkaðar heimildir',
      neverUsed: 'Aldrei notaður',
      createdViaIslandIs: 'island.is',
      createdViaAdmin: 'Jafnréttisstofa',

      revokeButton: 'Afturkalla',
      revokeConfirmTitle: 'Afturkalla aðgangslykil?',
      revokeConfirmMessage:
        'Lykillinn hættir samstundis að virka og ekki er unnt að taka það til baka. Hugbúnaður sem notar hann getur ekki skilað skýrslum fyrr en nýr lykill hefur verið settur upp.',
      revokeConfirmButton: 'Afturkalla lykil',
      revokedToast: 'Aðgangslykill afturkallaður',
      revokeErrorToast: 'Villa við að afturkalla aðgangslykil',

      modal: {
        title: 'Búa til aðgangslykil',
        labelLabel: 'Heiti (valfrjálst)',
        labelPlaceholder: 'T.d. nafn launakerfisins',
        labelHint:
          'Heitið er eingöngu til að greina lykla að — það hefur engin áhrif á aðgang.',
        expiresLabel: 'Gildistími',
        expiresHint:
          'Lykillinn hættir að virka að gildistíma loknum. Hægt er að afturkalla hann hvenær sem er.',
        expires90Days: '90 dagar',
        expires1Year: '1 ár',
        expires2Years: '2 ár',
        expiresNever: 'Ótímabundinn',
        createButton: 'Búa til lykil',
        cancelButton: 'Hætta við',
        createErrorToast: 'Villa við að búa til aðgangslykil',

        // The one-time reveal
        createdTitle: 'Lykillinn var búinn til',
        createdWarning:
          'Afritaðu lykilinn núna. Hann er ekki geymdur og verður ekki sýndur aftur — ef hann týnist þarf að búa til nýjan.',
        copyButton: 'Afrita',
        copiedToast: 'Lykill afritaður',
        copyError:
          'Ekki var unnt að afrita lykilinn. Afritaðu hann handvirkt áður en þú lokar.',
        doneButton: 'Loka',
        // The window was closed while the key was still being created, so its
        // secret was never shown and cannot be recovered.
        createdAfterCloseToast:
          'Lykill var búinn til eftir að glugganum var lokað og verður ekki sýndur. Afturkallaðu hann og búðu til nýjan.',
      },
    },

    comments: {
      label: 'Athugasemdir',
      placeholder: 'Bættu við athugasemd',
      submit: 'Vista athugasemd',
    },
  },
  quarantineModal: {
    title: 'Setja í var',
    // The company name stays its own node so the caller can emphasise it.
    description: (companyName: ReactNode): ReactNode[] => [
      'Ertu viss um að þú viljir setja ',
      companyName,
      ' í var?',
    ],
    confirmButton: 'Staðfesta',
  },
  dailyFinesModal: {
    title: 'Hefja dagsektarferli',
    description: (companyName: ReactNode): ReactNode[] => [
      'Ertu viss um að þú viljir hefja dagsektarferli fyrir ',
      companyName,
      '?',
    ],
    confirmButton: 'Staðfesta',
  },
}

export const usersText = {
  heroTitle: 'Notendur',
  heroDescription:
    'Hér eru skráðir notendur kerfisins. Hægt er að bæta við nýjum notendum, breyta upplýsingum eða óvirkja notendur.',
  createButton: 'Nýr notandi',
  showInactive: 'Sýna óvirka',
  hideInactive: 'Fela óvirka',
  resultsText: 'notendur fundust',
  noData: 'Engir notendur skráðir',
  active: 'Virkur',
  inactive: 'Óvirkur',
  actionsHeading: 'Aðgerðir',
  roleLabel: 'Hlutverk',
  roleAdmin: 'Stjórnandi',
  roleEditor: 'Ritstjórn',
  modal: {
    createTitle: 'Nýr notandi',
    editTitle: 'Breyta notanda',
    nationalIdLabel: 'Kennitala',
    lookupButton: 'Fletta upp',
    lookupHint:
      'Sláðu inn kennitölu og flettu upp í þjóðskrá. Nafn er sótt þaðan, en netfang og síma þarf að skrá.',
    // The registry's full name, shown because the two locked fields are that
    // name split at its last space — so a wrong split is visible here.
    nameFromRegistryHint: (name: string) =>
      `Nafn í þjóðskrá: ${name}. Skráðu netfang og síma og veldu hlutverk.`,
    notFoundTitle: 'Kennitala fannst ekki',
    unusableKennitalaTitle: 'Ekki hægt að nota þessa kennitölu',
    lookupErrorTitle: 'Villa við uppflettingu',
    lookupError:
      'Ekki tókst að fletta kennitölunni upp í þjóðskrá. Reyndu aftur.',
    alreadyUserTitle: 'Notandi er þegar til',
    firstNameLabel: 'Fornafn',
    lastNameLabel: 'Eftirnafn',
    roleLabel: 'Hlutverk',
    roleAdmin: 'Stjórnandi',
    roleEditor: 'Ritstjórn',
    statusEyebrow: 'Staða notanda',
    activeLabel: 'Virkur notandi',
    create: 'Stofna notanda',
    save: 'Vista breytingar',
    createSuccess: 'Notandi stofnaður',
    saveSuccess: 'Breytingar vistaðar',
    createError: 'Villa við stofnun notanda',
    userAlreadyExists:
      'Notandi með þessari kennitölu er þegar til. Athugaðu hvort hann geti verið í listanum yfir óvirka notendur.',
    saveError: 'Villa við vistun breytinga',
  },
}

export const systemSettingsText = {
  heroTitle: 'Kerfisstillingar',
  heroDescription:
    'Hér má sjá stillingar sem gilda fyrir allt kerfið. Breytingar á þeim hafa áhrif á allar skýrslur sem eru reiknaðar eftir að breytingin er vistuð.',
  heroImageAlt: 'Kerfisstillingar',
  actionsHeading: 'Aðgerðir',
  tabSalary: 'Launamunur',
  tabMailbox: 'Pósthólfið',
  thresholdHeading: 'Leyfilegur launamunur',
  thresholdLabel: 'Hámark á launamun karla og kvenna',
  // ⚠️ Rewritten when the ±band was retired. This used to read "sjálfvirka
  // greiningu á grunnlaunum … helming hlutfallsins til hvorrar áttar frá
  // reiknaðri viðmiðunarlínu", which described all three retired mechanics at
  // once: base salary rather than tímakaup, the halving, and a two-sided band
  // around a fitted line. Nothing halves the ratio any more and no per-employee
  // band exists — the figure is compared whole, once, per workplace. Keep this
  // string in step with `report-auto-review.constants.ts`; an admin lowers this
  // number irreversibly, so it must say what it actually controls.
  thresholdDescription:
    'Hlutfallið er viðmiðið sem óskýrður launamunur hvers vinnustaðar er mældur við. Fari óskýrður launamunur yfir hlutfallið þarf vinnustaðurinn að skila áætlun um úrbætur.',
  irreversibleTitle: 'Aðeins er hægt að lækka hlutfallið',
  irreversibleMessage:
    'Hlutfallið þrengist um hver áramót og verður aldrei rýmkað aftur. Þegar lækkun hefur verið vistuð er ekki hægt að hækka hlutfallið á ný.',
  lowerButton: 'Lækka hlutfall',
  historyHeading: 'Breytingaskrá',
  historyNoData: 'Engar breytingar hafa verið gerðar',
  historyValueLabel: 'Hlutfall',
  historyPeriodLabel: 'Gildistími',
  historyCurrent: 'Í gildi',
  historyUntil: (date: string) => `Gilti til ${date}`,
  modal: {
    title: 'Lækka leyfilegan launamun',
    currentLabel: 'Núgildandi hlutfall',
    newValueLabel: 'Nýtt hlutfall (%)',
    tooHigh: (current: string) =>
      `Nýtt hlutfall verður að vera lægra en ${current}%`,
    notANumber: 'Sláðu inn tölu hærri en 0, með mest tveimur aukastöfum',
    currentValueMalformed:
      'Núgildandi hlutfall er ekki gild tala og því er ekki hægt að lækka það. Hafðu samband við kerfisstjóra.',
    continue: 'Halda áfram',
    back: 'Til baka',
    confirmTitle: 'Þessi breyting er óafturkræf',
    confirmMessage: (current: string, next: string) =>
      `Þú ert að lækka leyfilegan launamun úr ${current}% í ${next}%. Ekki er hægt að hækka hlutfallið aftur eftir að breytingin hefur verið vistuð.`,
    confirmButton: 'Lækka hlutfall',
    saveSuccess: 'Hlutfallið hefur verið lækkað',
    saveError: 'Villa við vistun hlutfalls',
  },
  mailbox: {
    descriptionFlagOff: 'Allar tilkynningar eru sendar með tölvupósti',
    descriptionNone: 'Ekkert fyrirtæki er valið',
    descriptionList:
      'Önnur fyrirtæki fá tölvupóst og staðfestingar á móttöku til þeirra bíða',
    descriptionAll:
      'Tilkynningar fara í pósthólf fyrirtækjanna á island.is í gegnum One í stað tölvupósts',
    loadError: 'Ekki tókst að sækja stillinguna. Reyndu aftur síðar.',
    titleFlagOff: 'Pósthólfið er óvirkt',
    titleNone: 'Pósthólfið er virkt',
    titleList: (n: number) => `Pósthólfið er virkt fyrir ${n} fyrirtæki`,
    titleAll: 'Pósthólfið er virkt fyrir öll fyrirtæki',
    selectedHeading: 'Fyrirtæki sem fá tilkynningar í pósthólf',
    checkButton: 'Prófa tengingu',
    checkOkTitle: 'Tenging við One virkar',
    checkFailedTitle: 'Tenging við One mistókst',
    checkedAt: (time: string) => `Prófað kl. ${time}`,
    checkFailedMessage: (reason: string, time: string) =>
      `${reason}. Prófað kl. ${time}`,
    checkError: 'Ekki tókst að prófa tenginguna',
    recentMovedText: 'Nýlegar sendingar í pósthólf eru á síðunni',
    recentMovedLink: 'Tilkynningar',
    unknownCompany: 'Fannst ekki í fyrirtækjaskrá',
    removeButton: 'Fjarlægja',
    removeSuccess: 'Fyrirtækið hefur verið fjarlægt',
    removeError: 'Ekki tókst að fjarlægja fyrirtækið',
    historyHeading: 'Fyrri stillingar',
    historyUntilLabel: 'Gilti til',
    modeNone: 'Engin fyrirtæki',
    modeAll: 'Öll fyrirtæki',
    modeList: 'Valin fyrirtæki',
    editButton: 'Breyta',
    historyValueLabel: 'Stilling',
    modal: {
      title: 'Pósthólfið',
      modeLabel: 'Hverjir fá tilkynningar í pósthólf?',
      nationalIdsLabel: 'Kennitölur',
      nationalIdsPlaceholder: 'Ein eða fleiri kennitölur, aðskildar með kommu',
      nationalIdsInvalid: (values: string) => `Ekki gild kennitala: ${values}`,
      unchanged: 'Engin breyting frá núgildandi stillingu',
      heldReceiptsTitle: 'Staðfestingar á móttöku sem bíða fara af stað',
      heldReceiptsMessage:
        'Allar staðfestingar á móttöku sem bíða og eiga enn við fara í pósthólf fyrirtækjanna sem bætast við, sama hversu gamlar þær eru. Ákveðið fyrst hvort eldri staðfestingar eigi að fara, og afgreiðið þær sem ekki eiga að fara áður en vistað er.',
      nationalIdsEmpty: 'Sláðu inn að minnsta kosti eina kennitölu',
      allWarningTitle: 'Öll fyrirtæki fá bréf í pósthólf',
      allWarningMessage:
        'Allar nýjar tilkynningar, og allar staðfestingar á móttöku sem bíða og eiga enn við, fara í pósthólf fyrirtækjanna á island.is. Á prófunarumhverfi fara þær í raunveruleg pósthólf, því það tengist One í rekstri.',
      confirmAllTitle: 'Opna pósthólf fyrir öll fyrirtæki?',
      confirmAllMessage:
        'Tilkynningar til allra fyrirtækja í skránni fara héðan í frá í pósthólf þeirra á island.is í stað tölvupósts.',
      confirmAllButton: 'Já, öll fyrirtæki',
      continue: 'Halda áfram',
      back: 'Til baka',
      save: 'Vista',
      saveSuccess: 'Stillingin hefur verið vistuð',
      saveError: 'Villa við vistun stillingar',
    },
  },
}

export const loginText = {
  heading: 'Innskráning',
  description:
    'Skráðu þig inn í kerfi Jafnréttisstofu með rafrænum skilríkjum.',
  submitButton: 'Skrá inn með rafrænum skilríkjum',
  errorTitle: 'Innskráning mistókst',
  errorMessage: 'Ekki tókst að skrá þig inn. Reyndu aftur síðar.',
}

export const errorPageText = {
  heading: 'Villa við innskráningu',
  accessDenied: 'Þú hefur ekki aðgang að þessu kerfi.',
  defaultError:
    'Eitthvað fór úrskeiðis við innskráningu. Vinsamlegast reyndu aftur.',
}

export const notFoundText = {
  title: 'Síða fannst ekki',
  message:
    'Ekkert fannst á þessari slóð. Mögulega hefur síðan verið fjarlægð eða færð til.',
}

export const reportNotFoundText = {
  title: 'Skýrsla fannst ekki',
  message:
    'Engin skýrsla fannst með þetta auðkenni. Mögulega hefur hún verið fjarlægð eða auðkennið er rangt.',
  backToOverview: 'Til baka í yfirlit',
}

export const serverErrorText = {
  title: 'Eitthvað fór úrskeiðis',
  message:
    'Villa kom upp við að sækja gögn. Vinsamlegast reyndu aftur síðar eða hafðu samband við kerfisstjóra ef vandinn líður áfram.',
  tryAgain: 'Reyna aftur',
  backToOverview: 'Til baka í yfirlit',
}

export const headerText = {
  logoAlt: 'Jafnréttisstofa logo',
  brand: 'Jafnréttisstofa',
  controlPanelTitle: 'Stjórnborð',
  userMenuLabel: 'Notandi',
  logout: 'Útskrá',
}

export const sharedText = {
  breadcrumbHome: 'Forsíða',
  admin: 'Ritstjórn',
  unknown: 'Óþekkt',
  yesLabel: 'Já',
  noLabel: 'Nei',
  statusLabel: 'Staða',
  delete: 'Eyða',
  companies: 'Fyrirtæki',
  // Shared by every reviewer-assignment control (the report sidebar, the
  // overview's reviewer column), which all go through `useAssignReviewer`.
  reviewerAssign: {
    successToast: 'Úthlutun tókst.',
    errorToast: 'Villa við að úthluta starfsmanni.',
  },
  filter: {
    labelClearAll: 'Hreinsa allar síur',
    labelOpen: 'Opna síur',
    labelClose: 'Loka síum',
    labelClear: 'Hreinsa',
    labelTitle: 'Síur',
    labelResult: 'Sýna niðurstöður',
  },
  statusLabels: {
    DRAFT: 'Drög',
    SUBMITTED: 'Innsent',
    IN_REVIEW: 'Í vinnslu',
    APPROVED: 'Samþykkt',
    DENIED: 'Hafnað',
    SUPERSEDED: 'Útrunnið',
    POSTPONED: 'Frestað',
    WITHDRAWN: 'Dregin til baka',
  },
  typeLabels: {
    EQUALITY: 'Jafnréttisáætlun',
    SALARY: 'Skýrslugjöf',
    IMPROVEMENT_PLAN: 'Úrbótaáætlun',
  },
  genders: {
    male: 'Karl',
    female: 'Kona',
    neutral: 'Kynsegin',
    maleCount: 'Karlar',
    femaleCount: 'Konur',
  },
  form: {
    nameLabel: 'Nafn',
    jobTitleLabel: 'Starfsheiti',
    kennitalaLabel: 'Kennitala',
    emailLabel: 'Netfang',
    phoneLabel: 'Símanúmer',
    phoneShortLabel: 'Sími',
    genderLabel: 'Kyn',
    companyHeading: 'Fyrirtæki',
    companySelect: 'Veldu fyrirtæki',
    topManagerHeading: 'Æðsti stjórnandi',
    contactHeading: 'Tengiliður',
    reset: 'Hreinsa',
    submit: 'Senda inn',
    cancel: 'Hætta við',
    save: 'Vista',
    errorToast: 'Villa við innsendingu',
    companyLoadError:
      'Ekki tókst að sækja lista yfir fyrirtæki. Reyndu að endurhlaða síðuna.',
  },
  empty: {
    title: 'Ekkert fannst',
    message:
      'Engin gögn fundust. Vinsamlegast hafðu samband við fyrirtækið til að fá frekari upplýsingar.',
  },
  files: 'Skjöl',
}

/**
 * Vendor clients: accounting firms approved to file on behalf of the companies
 * that delegate to them. "Þjónustuaðili" is the term the consent screen on the
 * company-facing web uses too, so a firm is called the same thing on both sides.
 */
export const partnerClientsText = {
  heroTitle: 'Þjónustuaðilar',
  heroDescription:
    'Þjónustuaðilar, t.d. bókhaldsstofur, skila skýrslum fyrir hönd fyrirtækja sem hafa veitt þeim umboð til þess. Hér eru þeir samþykktir, og hér fá þeir aðgangslykla ef þeir geta ekki sótt þá sjálfir.',
  createButton: 'Nýr þjónustuaðili',
  empty: 'Engir þjónustuaðilar skráðir',
  loadError: 'Villa við að hlaða þjónustuaðila',

  colNationalId: 'Kennitala',
  colCreated: 'Samþykktur',
  colPayrollSystem: 'Launakerfi',
  listTitle: 'Samþykktir þjónustuaðilar',
  statusActive: 'Virkur',
  statusRevoked: 'Afturkallaður',
  showKeys: 'Sýna aðgangslykla',
  hideKeys: 'Fela aðgangslykla',

  revokeButton: 'Afturkalla þjónustuaðila',
  revokeConfirmTitle: 'Afturkalla þjónustuaðila?',
  revokeConfirmMessage:
    'Þjónustuaðilinn getur samstundis ekki lengur skilað skýrslum fyrir neitt fyrirtæki, hvaða lykla og umboð sem hann hefur. Ekki er unnt að taka það til baka — samþykkja þarf hann aftur, og fyrirtækin þurfa þá að veita umboð á ný.',
  revokeConfirmButton: 'Afturkalla',
  revokedToast: 'Þjónustuaðili afturkallaður',
  revokeErrorToast: 'Villa við að afturkalla þjónustuaðila',

  createModal: {
    title: 'Samþykkja þjónustuaðila',
    nameLabel: 'Heiti',
    nationalIdLabel: 'Kennitala',
    accessHint:
      'Þjónustuaðilinn fær fullan aðgang: að lesa og skila skýrslum og að vinna starfsmat. Hvert fyrirtæki ræður svo hvort það veitir honum umboð.',
    createButton: 'Samþykkja',
    cancelButton: 'Hætta við',
    createdToast: 'Þjónustuaðili samþykktur',
    createErrorToast: 'Villa við að samþykkja þjónustuaðila',
  },

  keys: {
    intro:
      'Þjónustuaðili sækir yfirleitt sína eigin lykla á þjónustuvefnum. Þessi listi er til vara.',
    issueButton: 'Búa til nýjan lykil',
    empty: 'Engir aðgangslyklar skráðir',
    loadError: 'Villa við að hlaða aðgangslykla',
    revokedToast: 'Aðgangslykill afturkallaður',
    revokeErrorToast: 'Villa við að afturkalla aðgangslykil',
    revokeConfirmMessage:
      'Lykillinn hættir samstundis að virka. Þjónustuaðilinn og aðrir lyklar hans halda sér.',
  },

  applications: {
    title: 'Umsóknir',
    intro:
      'Aðilar sækja um að verða þjónustuaðilar á Mínum síðum á island.is. Samþykkt umsókn stofnar þjónustuaðilann.',
    showDecided: 'Sýna afgreiddar umsóknir',
    hideDecided: 'Fela afgreiddar umsóknir',
    emptyPending: 'Engar umsóknir bíða afgreiðslu',
    loadError: 'Villa við að hlaða umsóknir',
    colSubmitted: 'Send',
    colSubmittedBy: 'Sendandi',
    colDecided: 'Afgreidd',
    colDecidedBy: 'Afgreitt af',
    unknownReviewer: 'Óþekktur starfsmaður',
    colReason: 'Ástæða',
    colContactEmail: 'Netfang',
    decisionEmailTo: (email: string) =>
      `Umsækjandi fær ákvörðunina senda í tölvupósti á ${email}.`,
    decisionEmailNone:
      'Ekkert netfang fylgdi umsókninni, svo enginn tölvupóstur verður sendur.',
    statusPending: 'Í bið',
    statusApproved: 'Samþykkt',
    statusRejected: 'Hafnað',
    approveButton: 'Samþykkja',
    rejectButton: 'Hafna',
    approvedToast: 'Umsókn samþykkt og þjónustuaðili stofnaður',
    approveErrorToast: 'Villa við að samþykkja umsókn',
    approveConfirmTitle: 'Samþykkja umsókn?',
    approveConfirmMessage:
      'Aðilinn verður þjónustuaðili með fullan aðgang: að lesa og skila skýrslum og að vinna starfsmat fyrir þau fyrirtæki sem veita honum umboð.',
    rejectConfirmTitle: 'Hafna umsókn?',
    reasonLabel: 'Ástæða (valfrjálst)',
    reasonHint: 'Umsækjandi sér ástæðuna á Mínum síðum.',
    rejectedToast: 'Umsókn hafnað',
    rejectErrorToast: 'Villa við að hafna umsókn',
  },
}

/** A notice's kind with its report's type, e.g. "Synjun jafnréttisáætlunar". */
const NOTICE_KIND_LABELS = {
  REPORT_SUBMITTED: {
    EQUALITY: 'Móttaka jafnréttisáætlunar',
    SALARY: 'Móttaka jafnlaunaskýrslu',
  },
  REPORT_APPROVED: {
    EQUALITY: 'Samþykki jafnréttisáætlunar',
    SALARY: 'Samþykki jafnlaunaskýrslu',
  },
  REPORT_DENIED: {
    EQUALITY: 'Synjun jafnréttisáætlunar',
    SALARY: 'Synjun jafnlaunaskýrslu',
  },
} satisfies Record<
  Exclude<
    NoticeIssueKindEnum,
    'SALARY_REPORT_DEADLINE_REMINDER' | 'EQUALITY_REPORT_DEADLINE_REMINDER'
  >,
  Record<ReportTypeEnum, string>
>

export const noticeIssuesText = {
  heroTitle: 'Tilkynningar',
  heroDescription:
    'Tilkynningar til fyrirtækja sem komust ekki til skila, í pósthólf á island.is eða í tölvupósti. Hér má senda þær aftur eða staðfesta stöðu þeirra eftir að hafa skoðað þær í One. Neðst eru nýjustu sendingarnar sem bárust í pósthólf.',
  heroImageAlt: 'Tilkynningar',
  recent: {
    heading: 'Nýlegar sendingar í pósthólf',
    noData: 'Engar sendingar í pósthólf enn',
    sentAtValue: (date: string, time: string) => `${date} kl. ${time}`,
    loadError: 'Ekki tókst að sækja nýlegar sendingar',
    columns: {
      kind: 'Tegund',
      company: 'Fyrirtæki',
      sentAt: 'Sent',
      document: 'Skjal í One',
    },
    deliveryKindLabels: {
      OVERDUE_NOTICE: 'Tilkynning um vanskil',
      FINES_PRECURSOR: 'Viðvörun um dagsektir',
      SALARY_REPORT_SUBMITTED: 'Staðfesting á móttöku, jafnlaunaskýrsla',
      EQUALITY_REPORT_SUBMITTED: 'Staðfesting á móttöku, jafnréttisáætlun',
      SALARY_REPORT_APPROVED: 'Samþykkt, jafnlaunaskýrsla',
      EQUALITY_REPORT_APPROVED: 'Samþykkt, jafnréttisáætlun',
      SALARY_REPORT_DENIED: 'Synjun, jafnlaunaskýrsla',
      EQUALITY_REPORT_DENIED: 'Synjun, jafnréttisáætlun',
      SALARY_REPORT_DEADLINE_REMINDER: 'Áminning, jafnlaunaskýrsla',
      EQUALITY_REPORT_DEADLINE_REMINDER: 'Áminning, jafnréttisáætlun',
      COMPANY_MESSAGE: 'Skilaboð úr fyrirtækjaskrá',
      COMPANY_MESSAGE_SALARY: 'Skilaboð úr fyrirtækjaskrá, jafnlaunaskýrsla',
      COMPANY_MESSAGE_EQUALITY: 'Skilaboð úr fyrirtækjaskrá, jafnréttisáætlun',
      // Typed by the enum, so a new kind without a label fails tsc instead of
      // showing its raw name.
    } satisfies Record<MailboxDeliveryKindEnum, string> as Record<
      string,
      string
    >,
  },
  kindLabels: {
    REPORT_SUBMITTED: 'Móttaka',
    REPORT_APPROVED: 'Samþykki',
    REPORT_DENIED: 'Synjun',
    SALARY_REPORT_DEADLINE_REMINDER: 'Áminning um jafnlaunaskýrslu',
    EQUALITY_REPORT_DEADLINE_REMINDER: 'Áminning um jafnréttisáætlun',
  } satisfies Record<NoticeIssueKindEnum, string>,
  noticeKindLabels: NOTICE_KIND_LABELS,
  statusLabels: {
    UNCERTAIN: 'Óvíst hvort sent',
    FAILED: 'Mistókst',
    STOPPED: 'Stöðvuð',
    IN_PROGRESS: 'Í vinnslu',
    HELD: 'Í bið',
  } satisfies Record<NoticeIssueStatusEnum, string>,
  deliveryStatusLabels: {
    PENDING: 'Ekki hafin',
    CASE_CREATED: 'Mál stofnað í One',
    DOCUMENT_CREATED: 'Skjal vistað í One, ekki sent',
    SENT: 'Sent í pósthólf',
    FAILED: 'Mistókst',
    UNCERTAIN: 'Óvíst hvort sent',
  } satisfies Record<MailboxDeliveryStatusEnum, string>,
  channelLabels: {
    EMAIL: 'Tölvupóstur',
    MAILBOX: 'Pósthólf',
  } satisfies Record<NoticeIssueChannelEnum, string>,
  loadError: 'Ekki tókst að sækja tilkynningarnar. Reyndu aftur síðar.',
  noData: 'Engar tilkynningar sem þarf að skoða.',
  noFilterMatch: 'Engar tilkynningar passa við síuna.',
  filter: {
    heading: 'Leit og síun',
    placeholder: 'Fyrirtæki eða skýrsla',
  },
  resultsText: 'tilkynningar',
  shownOf: (shown: number, total: number) => `Sýnir ${shown} af ${total}`,
  columns: {
    company: 'Fyrirtæki',
    channel: 'Leið',
    kind: 'Tegund',
    status: 'Staða',
    date: 'Dagsetning',
    action: '',
  },
  details: {
    report: 'Skýrsla',
    reason: 'Ástæða',
    mailbox: 'Staða í One',
    attempts: 'Tilraunir',
    lastAttempt: 'Síðasta tilraun',
    caseNumber: 'Málsnúmer í One',
    documentId: 'Auðkenni skjals í One',
    sentAt: 'One staðfesti sendingu',
    errorNumber: 'Villunúmer frá One',
  },
  /**
   * Why a notice stopped, by the API's reason code. Null where the status tag
   * already says it: a send that may have reached One, or one under way.
   */
  reasonLabels: {
    NO_RECIPIENT:
      'Ekkert netfang á skýrslunni og pósthólf á island.is er ekki opið fyrir fyrirtækið.',
    SEND_FAILED: 'Sending mistókst ítrekað.',
    MAILBOX_UNCERTAIN: null,
    MAILBOX_IN_PROGRESS: null,
    MAILBOX_ATTEMPTS_USED: 'Sending í pósthólf notaði allar tilraunir.',
    MAILBOX_OFF: 'Pósthólf á island.is er lokað.',
    WAITING_FOR_ONE: 'Bíður eftir að tenging við One opnist.',
    ONE_UNAVAILABLE: 'Ekki næst samband við One.',
    KIND_UNCONFIGURED:
      'Tegund tilkynningarinnar er ekki stillt fyrir pósthólf.',
    QUARANTINED: 'Fyrirtækið er í vari.',
    REPORT_NOT_FOUND: 'Skýrslan fannst ekki.',
    COMPANY_NOT_FOUND: 'Fyrirtækið fannst ekki.',
    DENIAL_REASON_NOT_FOUND: 'Ástæða synjunar fannst ekki.',
    UNKNOWN_KIND: 'Óþekkt tegund tilkynningar.',
    NOT_OWED: 'Staða skýrslunnar hefur breyst. Tilkynningin á ekki lengur við.',
    NOT_OWED_IN_ONE:
      'Staða skýrslunnar hefur breyst. Tilkynningin á ekki lengur við, en bréfið gæti verið í One.',
    OTHER: 'Óþekkt ástæða. Nánar í kerfisskrám.',
  } satisfies Record<NoticeReasonEnum, string | null>,
  actionButton: 'Aðgerðir',
  openReport: 'Opna skýrslu',
  retry: {
    title: 'Senda tilkynningu aftur',
    body: 'Tilkynningin fer aftur í biðröð og sendist fyrirtækinu við næstu keyrslu.',
    confirm: 'Senda aftur',
    success: 'Tilkynningin er komin aftur í biðröð',
    error: 'Ekki tókst að senda tilkynninguna aftur',
    noRecipientTitle: 'Ekkert netfang á skýrslunni',
    noRecipientClosed:
      'Pósthólf fyrirtækisins á island.is er ekki opið. Hafi netfangi verið bætt við skýrsluna fer tilkynningin í tölvupósti. Annars má opna pósthólfið fyrir fyrirtækið, því kennitalan dugar til að senda þangað.',
    noRecipientOpen:
      'Pósthólf fyrirtækisins á island.is er nú opið. Tilkynningin fer þangað.',
  },
  mailboxClosedTitle: 'Pósthólfið er lokað',
  mailboxClosed:
    'Pósthólf fyrirtækisins á island.is er ekki opið, svo ekki er hægt að senda bréfið. Opnaðu pósthólfið fyrir fyrirtækið og reyndu aftur.',
  mailboxSettingsLink: 'Stillingar pósthólfs',
  reconcile: {
    title: 'Senda bréfið aftur',
    // The document is in One; only the send is in doubt. A repeat is safe:
    // island.is answers it as already sent (mailbox-delivery README).
    sendStepBody: (documentId: string) =>
      `Skjalið ${documentId} er vistað í One en ekki er vitað hvort það fór í pósthólf fyrirtækisins. Það er óhætt að senda það aftur. Hafi það þegar borist skráir island.is það sem sent og fyrirtækið fær ekki annað bréf.`,
    // Unknown whether the document was filed. Filing it again would send a
    // second letter, so a person looks in One first.
    createStepBody: (caseNumber: string | null | undefined) =>
      caseNumber
        ? `Ekki er vitað hvort skjalið var vistað í One. Opnaðu mál ${caseNumber} í One og athugaðu hvort þar er skjal fyrir þessa tilkynningu.`
        : 'Ekki er vitað hvort skjalið var vistað í One. Finndu málið í One og athugaðu hvort þar er skjal fyrir þessa tilkynningu.',
    createStepWarning:
      'Ef skjalið er til og þú býrð til nýtt fær fyrirtækið bréfið tvisvar.',
    foundOption: 'Skjalið er í One',
    notFoundOption: 'Ekkert skjal er í One',
    documentIdLabel: 'Auðkenni skjalsins í One (ItemID)',
    documentIdRequired: 'Sláðu inn auðkenni skjalsins',
    sendFoundButton: 'Senda skjalið',
    sendNewButton: 'Búa til skjal og senda',
    sendButton: 'Senda aftur',
    sendStepDoneNote:
      'Sýni One að bréfið hafi þegar farið í pósthólfið má merkja það lokið í staðinn.',
    sentConfirmedTitle: 'Bréfið var sent',
    sentConfirmedBody: (date: string) =>
      `One staðfesti ${date} að bréfið fór í pósthólf fyrirtækisins. Merktu það lokið. Það verður ekki sent aftur.`,
    markDoneButton: 'Merkja lokið',
    notOwedTitle: 'Tilkynningin á ekki lengur við',
    notOwedBody: (caseNumber: string | null | undefined) =>
      caseNumber
        ? `Staða skýrslunnar hefur breyst svo tilkynningin verður ekki send aftur. Bréfið gæti þó þegar verið í One. Opnaðu mál ${caseNumber} í One og athugaðu hvort það var sent.`
        : 'Staða skýrslunnar hefur breyst svo tilkynningin verður ekki send aftur. Bréfið gæti þó þegar verið í One. Finndu málið í One og athugaðu hvort það var sent.',
    notOwedNote:
      'Ef bréfið var sent má merkja það lokið. Hafi það ekki farið er ekkert sent og tilkynningin stendur áfram á listanum.',
    confirmTitle: 'Athugaðu auðkennið',
    confirmItemId: (
      documentItemId: string,
      caseNumber: string | null | undefined,
      outcome: 'SENT' | 'NOT_SENT',
    ) => {
      const where = caseNumber
        ? `Skjal ${documentItemId} í máli ${caseNumber}`
        : `Skjal ${documentItemId} í One`
      return outcome === 'SENT'
        ? `${where} verður skráð sem sent fyrirtækinu. Gakktu úr skugga um að auðkennið sé rétt.`
        : `${where} verður sent í pósthólf fyrirtækisins. Gakktu úr skugga um að auðkennið sé rétt, því annars fær fyrirtækið rangt skjal.`
    },
    backButton: 'Til baka',
    confirmButton: 'Staðfesta',
    reminderNote:
      'Áminning er aðeins send aftur ef fyrirtækið er enn á sama tímabili og skilafresturinn hefur ekki breyst.',
    success: 'Staða vistuð',
    error: 'Ekki tókst að vista stöðuna',
  },
}

export const withholdingTaxText = {
  heroTitle: 'Skatturinn',
  heroDescription:
    'Prófun á vefþjónustu Skattsins um meðalfjölda starfsmanna. Sýnir fyrirtæki með 25–49 eða 50+ starfsmenn á völdu tekjuári. Engu er breytt í fyrirtækjaskránni.',
  heroImageAlt: 'Mynd af skjölum',
  incomeYearLabel: 'Tekjuár',
  fetch: 'Sækja',
  check: 'Prófa tengingu',
  checkOk: 'Tenging við Skattinn tókst',
  checkFailed: (reason: string | null | undefined) =>
    reason
      ? `Tenging við Skattinn tókst ekki: ${reason}`
      : 'Tenging við Skattinn tókst ekki',
  fetchError: 'Ekki tókst að sækja gögn frá Skattinum',
  idle: 'Veldu tekjuár og smelltu á Sækja.',
  absentNote:
    'Fyrirtæki sem vantar á listann eru með færri en 25 starfsmenn eða óþekkt hjá Skattinum.',
  skippedHeading: 'Línur sem stóðust ekki staðfestingu',
  skippedRow: (index: number) => `Lína ${index}`,
  noData: 'Engin fyrirtæki',
  resultsText: (incomeYear: number, total: number) =>
    `af ${total} fyrirtækjum á tekjuárinu ${incomeYear}`,
  resultsIdle: 'fyrirtæki',
  filter: {
    heading: 'Sía',
    queryPlaceholder: 'Leita eftir nafni eða kennitölu',
    noResults: 'Engar niðurstöður',
    band: 'Starfsmenn',
    isat: 'ÍSAT',
    isatPlaceholder: 'Veldu atvinnugrein',
    city: 'Staður',
    cityPlaceholder: 'Veldu stað',
    postcode: 'Póstnúmer',
    postcodePlaceholder: 'Veldu póstnúmer',
  },
  columns: {
    nationalId: 'Kennitala',
    name: 'Nafn',
    address: 'Lögheimili',
    postcode: 'Póstnúmer',
    city: 'Staður',
    cityId: 'Staðarnúmer',
    isatCode: 'ÍSAT-númer',
    isatText: 'ÍSAT-heiti',
    band: 'Starfsmenn',
    incomeYear: 'Tekjuár',
  },
}
