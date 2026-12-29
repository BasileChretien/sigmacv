import { asLocale, type Locale } from "./index";

/**
 * "Transparency" page copy, localized for all 10 supported languages. Typed as
 * Record<Locale, TransparencyStrings> so a missing translation is a compile
 * error. Used by the default `/transparency` and the localized
 * `/[locale]/transparency` routes.
 *
 * Source NAMES + technical proper nouns (OpenAlex, ORCID, Crossref, DataCite,
 * OpenAIRE, DBLP, UKRI/NIH/NSF, ClinicalTrials.gov, EU CTIS, WHO ICTRP, Open
 * Editors Plus, EPO, ROR, Wikidata, DOI, IRB, GitHub) live untranslated in the
 * `Transparency` component; only the prose is localized here. `navLabel` is the
 * short footer label.
 *
 * NOTE: non-English copy is an initial translation pending native review (same
 * convention as the SEO landing pages, /principles and /fair).
 */
export interface TransparencyStrings {
  metaTitle: string;
  metaDescription: string;
  heading: string;
  intro: string;
  sourcesHeading: string;
  sourcesLead: string;
  /** One-line "what we pull" per grouped source. */
  srcPublications: string;
  srcIdentity: string;
  srcOutputs: string;
  srcGrants: string;
  srcTrials: string;
  srcOther: string;
  matchingHeading: string;
  matchingBody: string;
  /** Caveat: an OpenAlex author id is an inferred cluster, not a self-asserted PID. */
  clusterNote: string;
  /** Honest under-coverage disclaimer (books/SSH, non-English, Global South). */
  coverageHeading: string;
  coverageBody: string;
  refreshHeading: string;
  refreshBody: string;
  /** The one source that is NOT live: Open Editors Plus, a dataset loaded about
   *  once a year. `{date}` is the month its edition was collected
   *  (`oepSnapshotDate`, from `lib/oep/snapshot.ts`). */
  refreshSnapshot: string;
  logHeading: string;
  logBody: string;
  controlHeading: string;
  controlBody: string;
  more: string;
  navLabel: string;
  backLink: string;
  /** "Our promises" trust block — the inverse of the dark patterns researchers distrust. */
  promisesHeading: string;
  promisesLead: string;
  /** The "we'll never…" promises, each a full sentence. */
  promises: string[];
  /** Open-source verifiability line (a GitHub source link is appended in the component). */
  promisesVerify: string;
  promisesVerifyLink: string;
  /** Short reassurance shown in the Publish/Share panel; links to this page. */
  publishNote: string;
}

const TRANSPARENCY_I18N: Record<Locale, TransparencyStrings> = {
  "en-US": {
    clusterNote:
      "One caveat about identifiers: an ORCID iD or a DOI is a persistent identifier that you or a publisher asserted, whereas an OpenAlex author id is an inferred cluster — an algorithm groups works by author and can over-merge two researchers who share a name. Works matched only by an OpenAlex cluster (not confirmed by your ORCID) are treated as lower-confidence and flagged for your review when they look out of place.",
    coverageHeading: "What it might miss",
    coverageBody:
      "Matching by identifier is precise, but the open sources it draws on are themselves incomplete: books and monographs, research published in languages other than English, and work from the Global South are all under-represented in OpenAlex, ORCID and Crossref. So your CV may not be the full picture — a limitation we would rather name than hide. You can add anything that is missing by its DOI, and nothing is ever removed without your say-so.",
    promisesHeading: "Our promises",
    promisesLead: "Some things SigmaCV will never do — and a few you can always count on:",
    promises: [
      "We'll never email your co-authors, or anyone, on your behalf.",
      "We'll never sell your data or show you ads.",
      "We'll never put your own data behind a paywall — SigmaCV is free for individual researchers.",
      "We'll never inflate your numbers: metrics are off by default and field-normalized, to support judgement rather than rankings.",
      "We'll never publish anything without your say-so — you choose what's public, field by field, and can export or delete everything at any time.",
      "We'll never guess who you are from your name — your work is matched by identifier (ORCID or DOI), and anything matched only by name waits for your confirmation.",
    ],
    promisesVerify:
      "And because SigmaCV is open source, anyone can verify these promises in the code —",
    promisesVerifyLink: "read the source",
    publishNote:
      "We never publish anything without your say-so — you control exactly what's shared.",
    metaTitle: "Transparency",
    metaDescription:
      "Where SigmaCV gets your CV data, how it decides what to include, how often a published CV refreshes, and what it logs — nothing, by default.",
    heading: "Transparency",
    intro:
      "SigmaCV builds your CV from open research databases and is honest about exactly where every entry comes from, how it decides what's yours, and what it stores about you. The short version: it logs nothing about how you use it by default.",
    sourcesHeading: "Where your CV data comes from",
    sourcesLead:
      "All of these are open, public sources. SigmaCV reads from them on your behalf — it never writes back to them:",
    srcPublications: "your publications, with citation metadata and field-normalized indicators.",
    srcIdentity: "your verified author identifier, institution names, and public profile links.",
    srcOutputs: "datasets, software and conference papers linked to your identifier.",
    srcGrants: "funding and grants.",
    srcTrials: "clinical trials you are listed on.",
    srcOther: "editorial roles and patents.",
    matchingHeading: "How it decides what's yours",
    matchingBody:
      "Anything matched by a unique identifier — your ORCID or a publication's DOI — is included automatically. Anything matched only by name and organization (some funders and registries have no identifier) is never added silently: it is flagged as a review candidate for you to confirm or reject. Your own name is highlighted by identifier, never by matching the text of a name.",
    refreshHeading: "How often it refreshes",
    refreshBody:
      "Your working CV updates whenever you re-sync. A CV you publish as a living page re-syncs from the sources automatically on a regular schedule, so it stays current without any action from you — and you can trigger a refresh yourself at any time.",
    refreshSnapshot:
      "One source is not live. Editorial roles come from Open Editors Plus, a dataset read from the journals' own websites; the edition SigmaCV uses was collected around {date}, and a new one is loaded about once a year. An editorial role that began since then will not show, and one that ended will still show, until the next edition. You can add or hide a role yourself at any time.",
    logHeading: "What we log",
    logBody:
      "By default, nothing about how you use the app. Research logging is optional: it serves a study on author disambiguation and CV composition approved by an ethics board (IRB), and it only records anything after you explicitly opt in. Site analytics are cookieless, first-party and aggregate-only — they never profile individuals.",
    controlHeading: "Your control",
    controlBody:
      "You choose what is published, field by field. You can export all your data at any time, and deleting your account removes it. Display choices (what to show, what to hide as “not mine”) are yours and stay local to your CV, unless you take part in the research study: they are then also recorded for it.",
    more: "Read the full privacy policy and the standards we follow, or inspect the source on GitHub:",
    navLabel: "Transparency",
    backLink: "← Back to SigmaCV",
  },
  "zh-CN": {
    clusterNote:
      "关于标识符的一点说明：ORCID iD 或 DOI 是你或出版方声明的持久标识符，而 OpenAlex 的作者 ID 是算法推断出的聚类——它按作者对成果进行分组，可能把两位同名研究者错误地合并。仅凭 OpenAlex 聚类（而非你的 ORCID）匹配到的成果会被视为置信度较低，并在看起来不合适时标记出来供你审核。",
    coverageHeading: "可能会遗漏什么",
    coverageBody:
      "按标识符匹配很精确，但其所依赖的开放数据源本身并不完整：图书与专著、以英语以外语言发表的研究，以及来自全球南方的成果，在 OpenAlex、ORCID 和 Crossref 中都存在覆盖不足。因此你的简历可能并不完整——这是我们宁愿明说而非隐瞒的局限。你可以通过 DOI 添加任何缺失的成果，未经你同意绝不会删除任何内容。",
    promisesHeading: "我们的承诺",
    promisesLead: "SigmaCV 永远不会做的一些事——以及一些你始终可以信赖的事：",
    promises: [
      "我们绝不会以你的名义向你的合作者或任何人发送邮件。",
      "我们绝不会出售你的数据或向你展示广告。",
      "我们绝不会把你自己的数据放在付费墙后——SigmaCV 对个人研究者免费。",
      "我们绝不会夸大你的数字：指标默认关闭并经过领域标准化，用以支持判断而非排名。",
      "未经你的同意，我们绝不会发布任何内容——你可以逐项选择公开哪些信息，并可随时导出或删除全部数据。",
      "我们绝不会根据姓名来猜测你是谁——你的成果通过标识符（ORCID 或 DOI）匹配，仅凭姓名匹配的内容会等待你确认。",
    ],
    promisesVerify: "而且由于 SigmaCV 是开源的，任何人都可以在代码中验证这些承诺——",
    promisesVerifyLink: "查看源代码",
    publishNote: "未经你的同意，我们绝不会发布任何内容——你完全掌控分享的内容。",
    metaTitle: "透明度",
    metaDescription:
      "SigmaCV 从哪里获取你的简历数据、如何决定包含哪些内容、已发布简历多久刷新一次，以及它记录了什么——默认情况下什么都不记录。",
    heading: "透明度",
    intro:
      "SigmaCV 从开放的研究数据库构建你的简历，并如实说明每一条目究竟来自哪里、如何判断哪些属于你，以及它保存了关于你的哪些信息。简而言之：默认情况下，它不会记录你如何使用它。",
    sourcesHeading: "你的简历数据来自哪里",
    sourcesLead: "以下都是开放、公开的来源。SigmaCV 代表你从中读取——它从不向其回写：",
    srcPublications: "你的论文，及其引用元数据和领域归一化指标。",
    srcIdentity: "你经过验证的作者标识符、机构名称和公开主页链接。",
    srcOutputs: "与你的标识符关联的数据集、软件和会议论文。",
    srcGrants: "资助和经费。",
    srcTrials: "登记有你的临床试验。",
    srcOther: "编辑角色和专利。",
    matchingHeading: "它如何判断哪些属于你",
    matchingBody:
      "凡是通过唯一标识符匹配的——你的 ORCID 或论文的 DOI——都会自动包含。仅通过姓名和机构匹配的（某些资助方和登记处没有标识符）绝不会被悄悄添加：它们会被标记为待审候选，由你确认或拒绝。你自己的名字通过标识符高亮，绝不通过匹配姓名文本。",
    refreshHeading: "它多久刷新一次",
    refreshBody:
      "每当你重新同步时，你的工作简历都会更新。你作为动态页面发布的简历会按固定计划自动从来源重新同步，因此无需你做任何操作即可保持最新——而且你随时可以自行触发刷新。",
    refreshSnapshot:
      "有一个来源不是实时的。编辑角色来自 Open Editors Plus，这是一个从各期刊网站采集的数据集；SigmaCV 目前使用的版本采集于{date}前后，大约每年载入一次新版本。此后开始的编辑角色要到下一版才会出现，此后结束的则会继续显示到下一版。你随时可以自行添加或隐藏某个角色。",
    logHeading: "我们记录什么",
    logBody:
      "默认情况下，关于你如何使用应用的内容一概不记录。研究记录是可选的：它用于一项已获伦理委员会（IRB）批准的作者消歧和简历构成研究，并且只有在你明确选择加入之后才会记录任何内容。站点分析是无 Cookie 的、第一方的，且仅为聚合数据——它们绝不会对个人进行画像。",
    controlHeading: "你的掌控",
    controlBody:
      "你逐字段地选择发布哪些内容。你可以随时导出你的全部数据，删除账户即可移除它。显示选择（显示什么、将什么隐藏为“非我所有”）由你决定，并仅保留在你的简历本地；如果你参与研究，它们也会为该研究被记录。",
    more: "阅读完整的隐私政策和我们所遵循的标准，或在 GitHub 上查看源代码：",
    navLabel: "透明度",
    backLink: "← 返回 SigmaCV",
  },
  "es-ES": {
    clusterNote:
      "Una advertencia sobre los identificadores: un iD de ORCID o un DOI es un identificador persistente que tú o una editorial habéis declarado, mientras que un id de autor de OpenAlex es un grupo inferido: un algoritmo agrupa los trabajos por autor y puede fusionar por error a dos investigadores que comparten nombre. Los trabajos emparejados solo por un grupo de OpenAlex (no confirmados por tu ORCID) se consideran de menor confianza y se marcan para tu revisión cuando parecen fuera de lugar.",
    coverageHeading: "Lo que podría faltar",
    coverageBody:
      "El emparejamiento por identificador es preciso, pero las fuentes abiertas de las que se nutre son en sí mismas incompletas: los libros y las monografías, la investigación publicada en lenguas distintas del inglés y el trabajo del Sur Global están infrarrepresentados en OpenAlex, ORCID y Crossref. Por eso tu CV puede no reflejar el panorama completo, una limitación que preferimos nombrar antes que ocultar. Puedes añadir lo que falte mediante su DOI, y nunca se elimina nada sin tu consentimiento.",
    promisesHeading: "Nuestras promesas",
    promisesLead:
      "Algunas cosas que SigmaCV nunca hará, y otras con las que siempre puedes contar:",
    promises: [
      "Nunca escribiremos a tus coautores, ni a nadie, en tu nombre.",
      "Nunca venderemos tus datos ni te mostraremos anuncios.",
      "Nunca pondremos tus propios datos tras un muro de pago: SigmaCV es gratuito para investigadores individuales.",
      "Nunca inflaremos tus cifras: las métricas están desactivadas por defecto y normalizadas por campo, para apoyar el juicio y no los rankings.",
      "Nunca publicaremos nada sin tu consentimiento: tú eliges qué es público, campo por campo, y puedes exportar o eliminar todo en cualquier momento.",
      "Nunca adivinaremos quién eres a partir de tu nombre: tu trabajo se vincula por identificador (ORCID o DOI), y lo que solo coincide por nombre espera tu confirmación.",
    ],
    promisesVerify:
      "Y como SigmaCV es de código abierto, cualquiera puede verificar estas promesas en el código:",
    promisesVerifyLink: "ver el código",
    publishNote:
      "Nunca publicamos nada sin tu consentimiento: tú controlas exactamente qué se comparte.",
    metaTitle: "Transparencia",
    metaDescription:
      "De dónde obtiene SigmaCV los datos de tu CV, cómo decide qué incluir, con qué frecuencia se actualiza un CV publicado y qué registra: nada, por defecto.",
    heading: "Transparencia",
    intro:
      "SigmaCV construye tu CV a partir de bases de datos abiertas de investigación y es honesto sobre de dónde procede exactamente cada entrada, cómo decide qué es tuyo y qué almacena sobre ti. En resumen: por defecto no registra nada sobre cómo lo usas.",
    sourcesHeading: "De dónde proceden los datos de tu CV",
    sourcesLead:
      "Todas estas son fuentes abiertas y públicas. SigmaCV lee de ellas en tu nombre; nunca escribe en ellas:",
    srcPublications:
      "tus publicaciones, con metadatos de cita e indicadores normalizados por campo.",
    srcIdentity:
      "tu identificador de autor verificado, los nombres de tus instituciones y los enlaces a tus perfiles públicos.",
    srcOutputs:
      "conjuntos de datos, software y artículos de congresos vinculados a tu identificador.",
    srcGrants: "financiación y subvenciones.",
    srcTrials: "ensayos clínicos en los que figuras.",
    srcOther: "funciones editoriales y patentes.",
    matchingHeading: "Cómo decide qué es tuyo",
    matchingBody:
      "Todo lo que coincide por un identificador único —tu ORCID o el DOI de una publicación— se incluye automáticamente. Todo lo que coincide solo por nombre y organización (algunos financiadores y registros no tienen identificador) nunca se añade en silencio: se marca como candidato a revisión para que lo confirmes o lo rechaces. Tu propio nombre se resalta por identificador, nunca por coincidencia del texto del nombre.",
    refreshHeading: "Con qué frecuencia se actualiza",
    refreshBody:
      "Tu CV de trabajo se actualiza cada vez que vuelves a sincronizar. Un CV que publicas como página viva se resincroniza desde las fuentes automáticamente según una programación regular, de modo que se mantiene al día sin que hagas nada, y puedes lanzar una actualización tú mismo en cualquier momento.",
    refreshSnapshot:
      "Una fuente no es en tiempo real. Las funciones editoriales proceden de Open Editors Plus, un conjunto de datos recogido de los sitios web de las propias revistas; la edición que usa SigmaCV se recogió hacia {date}, y se carga una nueva aproximadamente una vez al año. Una función editorial que haya empezado desde entonces no aparecerá, y una que haya terminado seguirá apareciendo, hasta la siguiente edición. Puedes añadir u ocultar una función tú mismo en cualquier momento.",
    logHeading: "Qué registramos",
    logBody:
      "Por defecto, nada sobre cómo usas la aplicación. El registro de investigación es opcional: sirve a un estudio sobre desambiguación de autores y composición de CV aprobado por un comité de ética (IRB), y solo registra algo después de que lo aceptes explícitamente. La analítica del sitio es sin cookies, de origen propio y solo agregada: nunca perfila a personas.",
    controlHeading: "Tu control",
    controlBody:
      "Tú eliges qué se publica, campo por campo. Puedes exportar todos tus datos en cualquier momento, y eliminar tu cuenta los borra. Las opciones de visualización (qué mostrar, qué ocultar como «no es mío») son tuyas y permanecen locales en tu CV, salvo que participes en el estudio de investigación: en ese caso también se registran para él.",
    more: "Lee la política de privacidad completa y las normas que seguimos, o inspecciona el código fuente en GitHub:",
    navLabel: "Transparencia",
    backLink: "← Volver a SigmaCV",
  },
  "fr-FR": {
    clusterNote:
      "Une précision sur les identifiants : un iD ORCID ou un DOI est un identifiant pérenne que vous ou un éditeur avez déclaré, tandis qu’un identifiant d’auteur OpenAlex est un regroupement inféré — un algorithme regroupe les travaux par auteur et peut fusionner à tort deux chercheurs qui portent le même nom. Les travaux rapprochés uniquement par un regroupement OpenAlex (non confirmés par votre ORCID) sont considérés comme moins fiables et signalés à votre vérification lorsqu’ils semblent déplacés.",
    coverageHeading: "Ce qui peut manquer",
    coverageBody:
      "L’appariement par identifiant est précis, mais les sources ouvertes sur lesquelles il s’appuie sont elles-mêmes incomplètes : les livres et monographies, la recherche publiée dans d’autres langues que l’anglais et les travaux des Suds sont tous sous-représentés dans OpenAlex, ORCID et Crossref. Votre CV peut donc ne pas donner une image complète — une limite que nous préférons nommer plutôt que masquer. Vous pouvez ajouter ce qui manque via son DOI, et rien n’est jamais supprimé sans votre accord.",
    promisesHeading: "Nos engagements",
    promisesLead:
      "Quelques choses que SigmaCV ne fera jamais — et d'autres sur lesquelles vous pouvez toujours compter :",
    promises: [
      "Nous n'écrirons jamais à vos coauteurs, ni à qui que ce soit, en votre nom.",
      "Nous ne vendrons jamais vos données et ne vous afficherons jamais de publicité.",
      "Nous ne mettrons jamais vos propres données derrière un péage — SigmaCV est gratuit pour les chercheurs individuels.",
      "Nous ne gonflerons jamais vos chiffres : les indicateurs sont désactivés par défaut et normalisés par domaine, pour soutenir le jugement plutôt que les classements.",
      "Nous ne publierons jamais rien sans votre accord — vous choisissez ce qui est public, champ par champ, et pouvez tout exporter ou supprimer à tout moment.",
      "Nous ne devinerons jamais qui vous êtes d'après votre nom — vos travaux sont rattachés par identifiant (ORCID ou DOI), et tout ce qui n'est associé que par le nom attend votre confirmation.",
    ],
    promisesVerify:
      "Et comme SigmaCV est open source, chacun peut vérifier ces engagements dans le code —",
    promisesVerifyLink: "voir le code source",
    publishNote:
      "Nous ne publions jamais rien sans votre accord — vous contrôlez exactement ce qui est partagé.",
    metaTitle: "Transparence",
    metaDescription:
      "D'où SigmaCV tire les données de votre CV, comment il décide quoi inclure, à quelle fréquence un CV publié se met à jour et ce qu'il enregistre : rien, par défaut.",
    heading: "Transparence",
    intro:
      "SigmaCV construit votre CV à partir de bases de données de recherche ouvertes et indique honnêtement d'où provient exactement chaque entrée, comment il détermine ce qui est à vous et ce qu'il conserve sur vous. En bref : par défaut, il n'enregistre rien sur la façon dont vous l'utilisez.",
    sourcesHeading: "D'où proviennent les données de votre CV",
    sourcesLead:
      "Ce sont toutes des sources ouvertes et publiques. SigmaCV les lit en votre nom — il n'y réécrit jamais :",
    srcPublications:
      "vos publications, avec leurs métadonnées de citation et des indicateurs normalisés par domaine.",
    srcIdentity:
      "votre identifiant d'auteur vérifié, les noms de vos institutions et les liens vers vos profils publics.",
    srcOutputs: "les jeux de données, logiciels et actes de conférence liés à votre identifiant.",
    srcGrants: "les financements et subventions.",
    srcTrials: "les essais cliniques où vous figurez.",
    srcOther: "les rôles éditoriaux et les brevets.",
    matchingHeading: "Comment il détermine ce qui est à vous",
    matchingBody:
      "Tout ce qui correspond à un identifiant unique — votre ORCID ou le DOI d'une publication — est inclus automatiquement. Tout ce qui ne correspond que par le nom et l'organisation (certains financeurs et registres n'ont pas d'identifiant) n'est jamais ajouté en silence : c'est signalé comme candidat à examiner, que vous confirmez ou rejetez. Votre propre nom est mis en évidence par identifiant, jamais par correspondance du texte d'un nom.",
    refreshHeading: "À quelle fréquence il se met à jour",
    refreshBody:
      "Votre CV de travail se met à jour à chaque resynchronisation. Un CV que vous publiez en page vivante se resynchronise depuis les sources automatiquement selon un calendrier régulier, et reste donc à jour sans aucune action de votre part — et vous pouvez déclencher une mise à jour vous-même à tout moment.",
    refreshSnapshot:
      "Une source n'est pas en temps réel. Les rôles éditoriaux proviennent d'Open Editors Plus, un jeu de données relevé sur les sites des revues elles-mêmes ; l'édition utilisée par SigmaCV a été collectée vers {date}, et une nouvelle est chargée environ une fois par an. Un rôle éditorial commencé depuis n'apparaîtra pas, et un rôle terminé restera affiché, jusqu'à l'édition suivante. Vous pouvez à tout moment ajouter ou masquer un rôle vous-même.",
    logHeading: "Ce que nous enregistrons",
    logBody:
      "Par défaut, rien sur la façon dont vous utilisez l'application. La journalisation de recherche est facultative : elle sert à une étude sur la désambiguïsation des auteurs et la composition des CV, approuvée par un comité d'éthique (IRB), et n'enregistre quoi que ce soit qu'après votre accord explicite. Les statistiques du site sont sans cookies, propriétaires et uniquement agrégées — elles ne profilent jamais les individus.",
    controlHeading: "Votre contrôle",
    controlBody:
      "Vous choisissez ce qui est publié, champ par champ. Vous pouvez exporter toutes vos données à tout moment, et supprimer votre compte les efface. Les choix d'affichage (ce qu'il faut montrer, ce qu'il faut masquer comme « pas à moi ») vous appartiennent et restent locaux à votre CV, sauf si vous participez à l'étude de recherche : ils sont alors aussi enregistrés pour elle.",
    more: "Lisez la politique de confidentialité complète et les normes que nous suivons, ou inspectez le code source sur GitHub :",
    navLabel: "Transparence",
    backLink: "← Retour à SigmaCV",
  },
  "de-DE": {
    clusterNote:
      "Ein Hinweis zu Identifikatoren: Eine ORCID iD oder ein DOI ist ein dauerhafter Identifikator, den Sie oder ein Verlag zugesichert haben, während eine OpenAlex-Autoren-ID ein abgeleitetes Cluster ist — ein Algorithmus gruppiert Werke nach Autor und kann zwei namensgleiche Forschende fälschlich zusammenführen. Werke, die nur über ein OpenAlex-Cluster (nicht durch Ihre ORCID bestätigt) zugeordnet wurden, gelten als weniger zuverlässig und werden zur Prüfung markiert, wenn sie unpassend erscheinen.",
    coverageHeading: "Was fehlen könnte",
    coverageBody:
      "Die Zuordnung per Identifikator ist präzise, doch die offenen Quellen, aus denen sie schöpft, sind selbst unvollständig: Bücher und Monografien, nicht-englischsprachige Forschung und Arbeiten aus dem Globalen Süden sind in OpenAlex, ORCID und Crossref durchweg unterrepräsentiert. Ihr Lebenslauf zeigt daher möglicherweise nicht das vollständige Bild — eine Grenze, die wir lieber benennen als verbergen. Fehlendes können Sie per DOI ergänzen, und nichts wird ohne Ihr Zutun entfernt.",
    promisesHeading: "Unsere Versprechen",
    promisesLead:
      "Einige Dinge, die SigmaCV niemals tun wird – und einige, auf die du dich immer verlassen kannst:",
    promises: [
      "Wir schreiben niemals deinen Koautorinnen und Koautoren oder irgendjemandem in deinem Namen.",
      "Wir verkaufen niemals deine Daten und zeigen dir keine Werbung.",
      "Wir stellen deine eigenen Daten niemals hinter eine Bezahlschranke – SigmaCV ist für einzelne Forschende kostenlos.",
      "Wir blähen deine Zahlen niemals auf: Kennzahlen sind standardmäßig aus und feldnormalisiert, um Urteilsvermögen statt Rankings zu unterstützen.",
      "Wir veröffentlichen niemals etwas ohne deine Zustimmung – du bestimmst Feld für Feld, was öffentlich ist, und kannst jederzeit alles exportieren oder löschen.",
      "Wir erraten niemals anhand deines Namens, wer du bist – deine Arbeiten werden über Kennungen (ORCID oder DOI) zugeordnet, und alles, was nur über den Namen passt, wartet auf deine Bestätigung.",
    ],
    promisesVerify:
      "Und weil SigmaCV quelloffen ist, kann jede Person diese Versprechen im Code überprüfen –",
    promisesVerifyLink: "den Quellcode ansehen",
    publishNote:
      "Wir veröffentlichen niemals etwas ohne deine Zustimmung – du steuerst genau, was geteilt wird.",
    metaTitle: "Transparenz",
    metaDescription:
      "Woher SigmaCV die Daten deines Lebenslaufs bezieht, wie es entscheidet, was aufgenommen wird, wie oft ein veröffentlichter Lebenslauf aktualisiert wird und was es protokolliert – standardmäßig nichts.",
    heading: "Transparenz",
    intro:
      "SigmaCV erstellt deinen Lebenslauf aus offenen Forschungsdatenbanken und legt offen, woher genau jeder Eintrag stammt, wie es entscheidet, was zu dir gehört, und was es über dich speichert. Kurz gesagt: Standardmäßig protokolliert es nichts darüber, wie du es nutzt.",
    sourcesHeading: "Woher die Daten deines Lebenslaufs stammen",
    sourcesLead:
      "All dies sind offene, öffentliche Quellen. SigmaCV liest sie in deinem Namen – es schreibt nie in sie zurück:",
    srcPublications: "deine Publikationen, mit Zitations-Metadaten und feldnormierten Indikatoren.",
    srcIdentity:
      "deine verifizierte Autoren-Kennung, Institutionsnamen und Links zu öffentlichen Profilen.",
    srcOutputs:
      "Datensätze, Software und Konferenzbeiträge, die mit deiner Kennung verknüpft sind.",
    srcGrants: "Förderungen und Drittmittel.",
    srcTrials: "klinische Studien, in denen du aufgeführt bist.",
    srcOther: "redaktionelle Rollen und Patente.",
    matchingHeading: "Wie es entscheidet, was zu dir gehört",
    matchingBody:
      "Alles, was über eine eindeutige Kennung übereinstimmt – deine ORCID oder die DOI einer Publikation – wird automatisch aufgenommen. Alles, was nur über Name und Organisation übereinstimmt (manche Förderer und Register haben keine Kennung), wird nie stillschweigend hinzugefügt: Es wird als Prüfkandidat markiert, den du bestätigst oder ablehnst. Dein eigener Name wird über die Kennung hervorgehoben, nie durch Abgleich des Namenstextes.",
    refreshHeading: "Wie oft er aktualisiert wird",
    refreshBody:
      "Dein Arbeits-Lebenslauf wird bei jeder Resynchronisierung aktualisiert. Ein als lebende Seite veröffentlichter Lebenslauf synchronisiert sich automatisch nach einem regelmäßigen Zeitplan erneut mit den Quellen und bleibt so ohne dein Zutun aktuell – und du kannst jederzeit selbst eine Aktualisierung auslösen.",
    refreshSnapshot:
      "Eine Quelle ist nicht live. Redaktionelle Rollen stammen aus Open Editors Plus, einem Datensatz, der direkt den Websites der Zeitschriften entnommen wird; die von SigmaCV verwendete Fassung wurde etwa im {date} erhoben, und ungefähr einmal im Jahr wird eine neue geladen. Eine redaktionelle Rolle, die seither begonnen hat, erscheint erst mit der nächsten Fassung, und eine, die geendet hat, wird bis dahin weiter angezeigt. Du kannst eine Rolle jederzeit selbst hinzufügen oder ausblenden.",
    logHeading: "Was wir protokollieren",
    logBody:
      "Standardmäßig nichts darüber, wie du die App nutzt. Die Forschungsprotokollierung ist optional: Sie dient einer von einer Ethikkommission (IRB) genehmigten Studie zur Autoren-Disambiguierung und zur Zusammenstellung von Lebensläufen und zeichnet erst nach deiner ausdrücklichen Zustimmung etwas auf. Die Website-Analyse ist cookielos, eigenbetrieben und ausschließlich aggregiert – sie erstellt nie Profile von Einzelpersonen.",
    controlHeading: "Deine Kontrolle",
    controlBody:
      "Du entscheidest Feld für Feld, was veröffentlicht wird. Du kannst all deine Daten jederzeit exportieren, und das Löschen deines Kontos entfernt sie. Anzeige-Entscheidungen (was angezeigt wird, was als „nicht von mir“ verborgen wird) gehören dir und bleiben lokal in deinem Lebenslauf, es sei denn, du nimmst an der Forschungsstudie teil: Dann werden sie auch dafür aufgezeichnet.",
    more: "Lies die vollständige Datenschutzerklärung und die Standards, die wir befolgen, oder sieh dir den Quellcode auf GitHub an:",
    navLabel: "Transparenz",
    backLink: "← Zurück zu SigmaCV",
  },
  "ja-JP": {
    clusterNote:
      "識別子についての注意点：ORCID iD や DOI は、あなたや出版社が付与した永続的識別子ですが、OpenAlex の著者 ID はアルゴリズムが推定したクラスターです——著者ごとに業績をまとめる際、同姓同名の二人の研究者を誤って統合することがあります。OpenAlex のクラスターだけで（あなたの ORCID で確認されずに）一致した業績は信頼度が低いものとして扱われ、そぐわないと思われる場合は確認のために印が付きます。",
    coverageHeading: "収録から漏れうるもの",
    coverageBody:
      "識別子による照合は正確ですが、その基となるオープンな情報源自体が不完全です：書籍・単著、英語以外の言語で発表された研究、グローバルサウスの業績は、OpenAlex・ORCID・Crossref のいずれでも十分に収録されていません。そのため CV が全体像を示していない可能性があります——私たちは、これを隠すのではなく明示することを選びます。不足分は DOI で追加でき、あなたの同意なく何かが削除されることは決してありません。",
    promisesHeading: "私たちの約束",
    promisesLead: "SigmaCV が決して行わないこと、そしていつでも信頼できることをいくつか：",
    promises: [
      "あなたの名義で、共著者や誰かにメールを送ることは決してありません。",
      "あなたのデータを販売したり、広告を表示したりすることは決してありません。",
      "あなた自身のデータを有料の壁の内側に置くことは決してありません——SigmaCV は個人の研究者には無料です。",
      "あなたの数値を水増しすることは決してありません。指標は既定でオフ、かつ分野で正規化されており、ランキングではなく判断を支えます。",
      "あなたの同意なしに何かを公開することは決してありません——何を公開するかを項目ごとに選べ、いつでもすべてをエクスポートまたは削除できます。",
      "名前からあなたが誰かを推測することは決してありません——あなたの業績は識別子（ORCID または DOI）で照合され、名前だけで一致したものは確認待ちになります。",
    ],
    promisesVerify:
      "そして SigmaCV はオープンソースなので、誰でもこれらの約束をコードで検証できます——",
    promisesVerifyLink: "ソースを見る",
    publishNote:
      "あなたの同意なしに公開することは決してありません——共有する内容はあなたが完全に管理します。",
    metaTitle: "透明性",
    metaDescription:
      "SigmaCV があなたの CV データをどこから取得し、何を含めるかをどう判断し、公開された CV がどのくらいの頻度で更新され、何を記録するか——既定では何も記録しません。",
    heading: "透明性",
    intro:
      "SigmaCV はオープンな研究データベースからあなたの CV を構築し、各項目が正確にどこから来たのか、何があなたのものかをどう判断するのか、そしてあなたについて何を保存するのかを率直に示します。要するに、既定ではあなたの利用方法について何も記録しません。",
    sourcesHeading: "あなたの CV データはどこから来るのか",
    sourcesLead:
      "これらはすべてオープンで公開された情報源です。SigmaCV はあなたに代わってそこから読み取ります——決して書き戻しません：",
    srcPublications: "あなたの論文と、その引用メタデータおよび分野正規化指標。",
    srcIdentity: "検証済みの著者識別子、所属機関名、公開プロフィールへのリンク。",
    srcOutputs: "あなたの識別子に紐づくデータセット・ソフトウェア・会議論文。",
    srcGrants: "助成金と研究資金。",
    srcTrials: "あなたが登録されている臨床試験。",
    srcOther: "編集者としての役割と特許。",
    matchingHeading: "何があなたのものかをどう判断するか",
    matchingBody:
      "一意の識別子——あなたの ORCID や論文の DOI——で一致したものは自動的に含まれます。氏名と所属のみで一致したもの（一部の助成機関や登録機関には識別子がありません）は決して黙って追加されません。レビュー候補として印が付き、あなたが承認または却下します。あなた自身の名前は識別子によって強調され、名前の文字列の一致では決して強調されません。",
    refreshHeading: "更新の頻度",
    refreshBody:
      "作業中の CV は、あなたが再同期するたびに更新されます。ライブページとして公開した CV は、定期的なスケジュールで自動的に情報源から再同期されるため、あなたが何もしなくても最新の状態に保たれます——また、いつでも自分で更新を実行できます。",
    refreshSnapshot:
      "情報源のうち1つはリアルタイムではありません。編集者としての役割は Open Editors Plus に基づいています。これは各ジャーナルのウェブサイトから収集されたデータセットです。SigmaCV が現在使っている版は{date}頃に収集されたもので、およそ年1回、新しい版に入れ替えます。それ以降に始まった役割は、次の版まで表示されません。終了した役割は、次の版まで表示されたままになります。役割はいつでも自分で追加したり非表示にしたりできます。",
    logHeading: "私たちが記録するもの",
    logBody:
      "既定では、あなたのアプリの使い方については何も記録しません。研究ログは任意です。倫理審査委員会（IRB）の承認を受けた、著者の名寄せと CV 構成に関する研究のためのもので、あなたが明示的に同意した後にのみ記録します。サイトの分析は Cookie を使わず、ファーストパーティで集計のみ——個人をプロファイリングすることは決してありません。",
    controlHeading: "あなたの管理",
    controlBody:
      "何を公開するかをフィールドごとに選べます。いつでも全データをエクスポートでき、アカウントを削除すればデータも削除されます。表示の選択（何を表示し、何を「自分のものではない」として非表示にするか）はあなたのもので、あなたの CV 内にローカルに保持されます。ただし、研究に参加した場合は、研究のためにも記録されます。",
    more: "完全なプライバシーポリシーと私たちが従う基準をお読みいただくか、GitHub でソースコードをご確認ください：",
    navLabel: "透明性",
    backLink: "← SigmaCV に戻る",
  },
  "pt-BR": {
    clusterNote:
      "Uma ressalva sobre identificadores: um iD ORCID ou um DOI é um identificador persistente que você ou uma editora declararam, ao passo que um id de autor do OpenAlex é um agrupamento inferido — um algoritmo agrupa os trabalhos por autor e pode fundir por engano dois pesquisadores que compartilham o nome. Trabalhos correspondidos apenas por um agrupamento do OpenAlex (não confirmados pelo seu ORCID) são tratados como de menor confiança e sinalizados para a sua revisão quando parecem fora de lugar.",
    coverageHeading: "O que pode faltar",
    coverageBody:
      "A correspondência por identificador é precisa, mas as fontes abertas de que ela depende são elas próprias incompletas: livros e monografias, pesquisas publicadas em línguas que não o inglês e trabalhos do Sul Global estão todos sub-representados no OpenAlex, no ORCID e no Crossref. Assim, seu currículo pode não ser o retrato completo — uma limitação que preferimos nomear a ocultar. Você pode adicionar o que faltar pelo DOI, e nada é removido sem a sua autorização.",
    promisesHeading: "Nossos compromissos",
    promisesLead:
      "Algumas coisas que o SigmaCV nunca fará — e outras com que você sempre pode contar:",
    promises: [
      "Nunca enviaremos e-mails aos seus coautores, nem a ninguém, em seu nome.",
      "Nunca venderemos seus dados nem mostraremos anúncios.",
      "Nunca colocaremos seus próprios dados atrás de um paywall — o SigmaCV é gratuito para pesquisadores individuais.",
      "Nunca inflaremos seus números: as métricas ficam desativadas por padrão e normalizadas por área, para apoiar o julgamento e não rankings.",
      "Nunca publicaremos nada sem o seu consentimento — você escolhe o que é público, campo por campo, e pode exportar ou excluir tudo a qualquer momento.",
      "Nunca adivinharemos quem você é pelo seu nome — seu trabalho é vinculado por identificador (ORCID ou DOI), e o que só corresponde pelo nome aguarda a sua confirmação.",
    ],
    promisesVerify:
      "E como o SigmaCV é de código aberto, qualquer pessoa pode verificar esses compromissos no código —",
    promisesVerifyLink: "ver o código",
    publishNote:
      "Nunca publicamos nada sem o seu consentimento — você controla exatamente o que é compartilhado.",
    metaTitle: "Transparência",
    metaDescription:
      "De onde o SigmaCV obtém os dados do seu currículo, como decide o que incluir, com que frequência um currículo publicado é atualizado e o que registra — nada, por padrão.",
    heading: "Transparência",
    intro:
      "O SigmaCV monta o seu currículo a partir de bases de dados abertas de pesquisa e é honesto sobre de onde vem exatamente cada entrada, como decide o que é seu e o que armazena sobre você. Em resumo: por padrão, não registra nada sobre como você o usa.",
    sourcesHeading: "De onde vêm os dados do seu currículo",
    sourcesLead:
      "Todas estas são fontes abertas e públicas. O SigmaCV lê delas em seu nome — nunca grava de volta nelas:",
    srcPublications:
      "suas publicações, com metadados de citação e indicadores normalizados por área.",
    srcIdentity:
      "seu identificador de autor verificado, nomes de instituições e links de perfis públicos.",
    srcOutputs:
      "conjuntos de dados, software e artigos de conferência vinculados ao seu identificador.",
    srcGrants: "financiamentos e auxílios.",
    srcTrials: "ensaios clínicos em que você consta.",
    srcOther: "funções editoriais e patentes.",
    matchingHeading: "Como ele decide o que é seu",
    matchingBody:
      "Tudo que corresponde por um identificador único — seu ORCID ou o DOI de uma publicação — é incluído automaticamente. Tudo que corresponde apenas por nome e organização (alguns financiadores e registros não têm identificador) nunca é adicionado silenciosamente: é marcado como candidato a revisão para que você confirme ou rejeite. Seu próprio nome é destacado por identificador, nunca por correspondência do texto de um nome.",
    refreshHeading: "Com que frequência é atualizado",
    refreshBody:
      "Seu currículo de trabalho é atualizado sempre que você sincroniza novamente. Um currículo que você publica como página viva ressincroniza das fontes automaticamente em uma programação regular, mantendo-se atual sem nenhuma ação sua — e você pode disparar uma atualização por conta própria a qualquer momento.",
    refreshSnapshot:
      "Uma fonte não é em tempo real. As funções editoriais vêm do Open Editors Plus, um conjunto de dados coletado nos sites dos próprios periódicos; a edição usada pelo SigmaCV foi coletada por volta de {date}, e uma nova é carregada cerca de uma vez por ano. Uma função editorial iniciada desde então não aparecerá, e uma encerrada continuará aparecendo, até a edição seguinte. Você pode adicionar ou ocultar uma função por conta própria a qualquer momento.",
    logHeading: "O que registramos",
    logBody:
      "Por padrão, nada sobre como você usa o aplicativo. O registro de pesquisa é opcional: serve a um estudo sobre desambiguação de autores e composição de currículos aprovado por um comitê de ética (IRB) e só registra algo depois que você optar explicitamente por participar. A análise do site é sem cookies, de origem própria e apenas agregada — nunca cria perfis de indivíduos.",
    controlHeading: "Seu controle",
    controlBody:
      "Você escolhe o que é publicado, campo por campo. Pode exportar todos os seus dados a qualquer momento, e excluir sua conta os remove. As escolhas de exibição (o que mostrar, o que ocultar como «não é meu») são suas e permanecem locais ao seu currículo, a menos que você participe do estudo de pesquisa: nesse caso, também são registradas para ele.",
    more: "Leia a política de privacidade completa e os padrões que seguimos, ou inspecione o código-fonte no GitHub:",
    navLabel: "Transparência",
    backLink: "← Voltar ao SigmaCV",
  },
  "it-IT": {
    clusterNote:
      "Una precisazione sugli identificatori: un iD ORCID o un DOI è un identificatore persistente che tu o un editore avete dichiarato, mentre un id autore di OpenAlex è un raggruppamento dedotto — un algoritmo raggruppa i lavori per autore e può fondere per errore due ricercatori con lo stesso nome. I lavori abbinati solo da un raggruppamento di OpenAlex (non confermati dal tuo ORCID) sono considerati a minore affidabilità e segnalati per la tua revisione quando sembrano fuori posto.",
    coverageHeading: "Che cosa potrebbe mancare",
    coverageBody:
      "L’abbinamento per identificatore è preciso, ma le fonti aperte da cui attinge sono a loro volta incomplete: i libri e le monografie, la ricerca pubblicata in lingue diverse dall’inglese e i lavori del Sud globale sono tutti sottorappresentati in OpenAlex, ORCID e Crossref. Il tuo CV potrebbe quindi non offrire il quadro completo — un limite che preferiamo dichiarare anziché nascondere. Puoi aggiungere ciò che manca tramite il suo DOI, e nulla viene mai rimosso senza il tuo consenso.",
    promisesHeading: "I nostri impegni",
    promisesLead: "Alcune cose che SigmaCV non farà mai — e altre su cui puoi sempre contare:",
    promises: [
      "Non scriveremo mai ai tuoi coautori, né a nessun altro, a tuo nome.",
      "Non venderemo mai i tuoi dati né ti mostreremo pubblicità.",
      "Non metteremo mai i tuoi dati dietro un paywall — SigmaCV è gratuito per i singoli ricercatori.",
      "Non gonfieremo mai i tuoi numeri: le metriche sono disattivate per impostazione predefinita e normalizzate per disciplina, per sostenere il giudizio e non le classifiche.",
      "Non pubblicheremo mai nulla senza il tuo consenso — scegli tu cosa è pubblico, campo per campo, e puoi esportare o eliminare tutto in qualsiasi momento.",
      "Non indovineremo mai chi sei dal tuo nome — i tuoi lavori sono associati tramite identificatore (ORCID o DOI), e ciò che corrisponde solo per nome attende la tua conferma.",
    ],
    promisesVerify:
      "E poiché SigmaCV è open source, chiunque può verificare questi impegni nel codice —",
    promisesVerifyLink: "vedi il codice",
    publishNote:
      "Non pubblichiamo mai nulla senza il tuo consenso — controlli esattamente ciò che viene condiviso.",
    metaTitle: "Trasparenza",
    metaDescription:
      "Da dove SigmaCV ottiene i dati del tuo CV, come decide cosa includere, con quale frequenza un CV pubblicato si aggiorna e cosa registra: nulla, per impostazione predefinita.",
    heading: "Trasparenza",
    intro:
      "SigmaCV costruisce il tuo CV a partire da banche dati di ricerca aperte ed è onesto su da dove proviene esattamente ogni voce, su come decide cosa è tuo e su cosa memorizza su di te. In breve: per impostazione predefinita non registra nulla su come lo usi.",
    sourcesHeading: "Da dove provengono i dati del tuo CV",
    sourcesLead:
      "Sono tutte fonti aperte e pubbliche. SigmaCV legge da esse per tuo conto — non vi riscrive mai:",
    srcPublications:
      "le tue pubblicazioni, con i metadati di citazione e indicatori normalizzati per campo.",
    srcIdentity:
      "il tuo identificativo d'autore verificato, i nomi delle istituzioni e i link ai profili pubblici.",
    srcOutputs: "set di dati, software e atti di convegno collegati al tuo identificativo.",
    srcGrants: "finanziamenti e fondi.",
    srcTrials: "le sperimentazioni cliniche in cui compari.",
    srcOther: "ruoli editoriali e brevetti.",
    matchingHeading: "Come decide cosa è tuo",
    matchingBody:
      "Tutto ciò che corrisponde tramite un identificativo univoco — il tuo ORCID o il DOI di una pubblicazione — viene incluso automaticamente. Tutto ciò che corrisponde solo per nome e organizzazione (alcuni finanziatori e registri non hanno un identificativo) non viene mai aggiunto in silenzio: viene segnalato come candidato da rivedere, che tu confermi o rifiuti. Il tuo nome viene evidenziato tramite l'identificativo, mai per corrispondenza del testo di un nome.",
    refreshHeading: "Con quale frequenza si aggiorna",
    refreshBody:
      "Il tuo CV di lavoro si aggiorna ogni volta che esegui una nuova sincronizzazione. Un CV che pubblichi come pagina viva si risincronizza dalle fonti automaticamente secondo una pianificazione regolare, restando così aggiornato senza alcuna azione da parte tua — e puoi avviare un aggiornamento tu stesso in qualsiasi momento.",
    refreshSnapshot:
      "Una fonte non è in tempo reale. I ruoli editoriali provengono da Open Editors Plus, un dataset ricavato dai siti delle riviste stesse; l'edizione usata da SigmaCV è stata raccolta intorno al mese di {date}, e ne viene caricata una nuova circa una volta all'anno. Un ruolo editoriale iniziato da allora non comparirà, e uno concluso continuerà a comparire, fino all'edizione successiva. Puoi aggiungere o nascondere un ruolo tu stesso in qualsiasi momento.",
    logHeading: "Cosa registriamo",
    logBody:
      "Per impostazione predefinita, nulla su come usi l'applicazione. La registrazione a fini di ricerca è facoltativa: serve a uno studio sulla disambiguazione degli autori e sulla composizione dei CV approvato da un comitato etico (IRB) e registra qualcosa solo dopo che hai aderito esplicitamente. Le statistiche del sito sono senza cookie, di prima parte e solo aggregate — non profilano mai le persone.",
    controlHeading: "Il tuo controllo",
    controlBody:
      "Scegli cosa viene pubblicato, campo per campo. Puoi esportare tutti i tuoi dati in qualsiasi momento, e l'eliminazione del tuo account li rimuove. Le scelte di visualizzazione (cosa mostrare, cosa nascondere come «non è mio») sono tue e restano locali al tuo CV, a meno che tu non partecipi allo studio di ricerca: in tal caso sono registrate anche per lo studio.",
    more: "Leggi l'informativa sulla privacy completa e gli standard che seguiamo, oppure ispeziona il codice sorgente su GitHub:",
    navLabel: "Trasparenza",
    backLink: "← Torna a SigmaCV",
  },
  "ko-KR": {
    clusterNote:
      "식별자에 대한 유의점: ORCID iD나 DOI는 당신이나 출판사가 부여한 영속 식별자이지만, OpenAlex 저자 ID는 알고리즘이 추론한 클러스터입니다 — 저자별로 업적을 묶는 과정에서 이름이 같은 두 연구자를 잘못 병합할 수 있습니다. OpenAlex 클러스터로만(당신의 ORCID로 확인되지 않고) 매칭된 업적은 신뢰도가 낮은 것으로 간주되며, 어울리지 않아 보이면 검토를 위해 표시됩니다.",
    coverageHeading: "누락될 수 있는 것",
    coverageBody:
      "식별자 기반 매칭은 정확하지만, 그 근거가 되는 공개 출처 자체가 불완전합니다: 도서와 단행본, 영어 이외 언어로 발표된 연구, 글로벌 사우스의 성과는 OpenAlex, ORCID, Crossref 모두에서 충분히 수록되지 않습니다. 따라서 이력서가 전체 모습을 담지 못할 수 있습니다 — 숨기기보다 밝히려는 한계입니다. 누락된 항목은 DOI로 추가할 수 있으며, 당신의 동의 없이 무엇도 삭제되지 않습니다.",
    promisesHeading: "우리의 약속",
    promisesLead: "SigmaCV가 절대 하지 않는 것들, 그리고 언제나 믿을 수 있는 것들:",
    promises: [
      "당신의 이름으로 공동저자나 그 누구에게도 절대 이메일을 보내지 않습니다.",
      "당신의 데이터를 판매하거나 광고를 보여주지 않습니다.",
      "당신의 데이터를 유료 장벽 뒤에 두지 않습니다 — SigmaCV는 개인 연구자에게 무료입니다.",
      "당신의 수치를 부풀리지 않습니다: 지표는 기본적으로 꺼져 있고 분야별로 정규화되어, 순위가 아니라 판단을 돕습니다.",
      "당신의 동의 없이 어떤 것도 공개하지 않습니다 — 무엇을 공개할지 항목별로 선택할 수 있고, 언제든 모든 데이터를 내보내거나 삭제할 수 있습니다.",
      "이름으로 당신이 누구인지 추측하지 않습니다 — 당신의 성과는 식별자(ORCID 또는 DOI)로 연결되며, 이름만으로 일치한 항목은 당신의 확인을 기다립니다.",
    ],
    promisesVerify:
      "그리고 SigmaCV는 오픈 소스이므로 누구나 코드에서 이 약속들을 확인할 수 있습니다 —",
    promisesVerifyLink: "소스 보기",
    publishNote:
      "당신의 동의 없이 어떤 것도 공개하지 않습니다 — 무엇을 공유할지 당신이 완전히 통제합니다.",
    metaTitle: "투명성",
    metaDescription:
      "SigmaCV가 당신의 CV 데이터를 어디서 가져오는지, 무엇을 포함할지 어떻게 결정하는지, 게시된 CV가 얼마나 자주 갱신되는지, 그리고 무엇을 기록하는지 — 기본적으로는 아무것도 기록하지 않습니다.",
    heading: "투명성",
    intro:
      "SigmaCV는 개방형 연구 데이터베이스에서 당신의 CV를 구성하며, 각 항목이 정확히 어디서 왔는지, 무엇이 당신의 것인지 어떻게 판단하는지, 그리고 당신에 대해 무엇을 저장하는지 솔직하게 밝힙니다. 요약하면, 기본적으로 당신이 앱을 어떻게 사용하는지에 대해 아무것도 기록하지 않습니다.",
    sourcesHeading: "당신의 CV 데이터는 어디서 오는가",
    sourcesLead:
      "이들은 모두 개방되고 공개된 출처입니다. SigmaCV는 당신을 대신해 이들로부터 읽기만 하며, 절대 되쓰지 않습니다:",
    srcPublications: "당신의 논문과 그 인용 메타데이터 및 분야 정규화 지표.",
    srcIdentity: "검증된 저자 식별자, 소속 기관명, 공개 프로필 링크.",
    srcOutputs: "당신의 식별자에 연결된 데이터셋, 소프트웨어, 학술대회 논문.",
    srcGrants: "연구비와 보조금.",
    srcTrials: "당신이 등재된 임상시험.",
    srcOther: "편집 역할과 특허.",
    matchingHeading: "무엇이 당신의 것인지 어떻게 판단하는가",
    matchingBody:
      "고유 식별자 — 당신의 ORCID나 논문의 DOI — 로 일치하는 것은 자동으로 포함됩니다. 이름과 소속으로만 일치하는 것(일부 지원 기관과 등록처에는 식별자가 없습니다)은 결코 조용히 추가되지 않습니다. 검토 후보로 표시되어 당신이 확인하거나 거부합니다. 당신 자신의 이름은 식별자로 강조되며, 이름 문자열의 일치로는 결코 강조되지 않습니다.",
    refreshHeading: "얼마나 자주 갱신되는가",
    refreshBody:
      "작업 중인 CV는 다시 동기화할 때마다 갱신됩니다. 살아 있는 페이지로 게시한 CV는 정기적인 일정에 따라 출처에서 자동으로 다시 동기화되어, 당신이 아무 작업을 하지 않아도 최신 상태로 유지됩니다 — 그리고 언제든지 직접 갱신을 실행할 수 있습니다.",
    refreshSnapshot:
      "실시간이 아닌 출처가 하나 있습니다. 편집 역할은 각 학술지 웹사이트에서 수집한 데이터셋인 Open Editors Plus에서 가져옵니다. SigmaCV가 사용하는 판은 {date} 무렵에 수집되었으며, 약 1년에 한 번 새 판으로 교체됩니다. 그 이후에 시작된 편집 역할은 다음 판까지 표시되지 않고, 종료된 역할은 다음 판까지 그대로 표시됩니다. 역할은 언제든지 직접 추가하거나 숨길 수 있습니다.",
    logHeading: "우리가 기록하는 것",
    logBody:
      "기본적으로, 당신이 앱을 어떻게 사용하는지에 대해서는 아무것도 기록하지 않습니다. 연구 기록은 선택 사항입니다. 윤리위원회(IRB)의 승인을 받은 저자 식별 모호성 해소 및 CV 구성에 관한 연구를 위한 것이며, 당신이 명시적으로 동의한 후에만 무언가를 기록합니다. 사이트 분석은 쿠키를 사용하지 않고, 자체적이며, 집계 전용입니다 — 결코 개인을 프로파일링하지 않습니다.",
    controlHeading: "당신의 통제권",
    controlBody:
      "무엇을 게시할지 항목별로 선택합니다. 언제든지 모든 데이터를 내보낼 수 있으며, 계정을 삭제하면 데이터도 제거됩니다. 표시 선택(무엇을 보이고, 무엇을 '내 것이 아님'으로 숨길지)은 당신의 것이며 당신의 CV에 로컬로 유지됩니다. 다만 연구에 참여하면 연구를 위해서도 기록됩니다.",
    more: "전체 개인정보 처리방침과 우리가 따르는 표준을 읽어 보거나, GitHub에서 소스 코드를 확인하세요:",
    navLabel: "투명성",
    backLink: "← SigmaCV로 돌아가기",
  },
  "ru-RU": {
    clusterNote:
      "Уточнение об идентификаторах: ORCID iD или DOI — это постоянный идентификатор, заявленный вами или издателем, тогда как идентификатор автора в OpenAlex — это выведенный кластер: алгоритм группирует работы по автору и может ошибочно объединить двух исследователей с одинаковыми именами. Работы, сопоставленные только по кластеру OpenAlex (не подтверждённые вашим ORCID), считаются менее надёжными и помечаются для вашей проверки, когда выглядят неуместно.",
    coverageHeading: "Что может быть пропущено",
    coverageBody:
      "Сопоставление по идентификатору точно, но сами открытые источники неполны: книги и монографии, исследования не на английском языке и работы Глобального Юга недостаточно охвачены в OpenAlex, ORCID и Crossref. Поэтому ваше резюме может отражать не всю картину — ограничение, которое мы предпочитаем назвать, а не скрыть. Недостающее можно добавить по DOI, и ничто не удаляется без вашего согласия.",
    promisesHeading: "Наши обязательства",
    promisesLead:
      "Несколько вещей, которые SigmaCV никогда не сделает, — и те, на которые вы всегда можете рассчитывать:",
    promises: [
      "Мы никогда не будем писать вашим соавторам или кому-либо ещё от вашего имени.",
      "Мы никогда не будем продавать ваши данные и показывать вам рекламу.",
      "Мы никогда не спрячем ваши собственные данные за платный доступ — SigmaCV бесплатен для отдельных исследователей.",
      "Мы никогда не будем завышать ваши показатели: метрики по умолчанию отключены и нормализованы по области, чтобы поддерживать суждение, а не рейтинги.",
      "Мы никогда не опубликуем ничего без вашего согласия — вы выбираете, что является публичным, по каждому полю, и можете в любой момент экспортировать или удалить все данные.",
      "Мы никогда не будем угадывать, кто вы, по вашему имени — ваши работы сопоставляются по идентификатору (ORCID или DOI), а то, что совпало только по имени, ждёт вашего подтверждения.",
    ],
    promisesVerify:
      "И поскольку SigmaCV имеет открытый исходный код, любой может проверить эти обязательства в коде —",
    promisesVerifyLink: "посмотреть исходный код",
    publishNote:
      "Мы никогда не публикуем ничего без вашего согласия — вы полностью контролируете, чем делиться.",
    metaTitle: "Прозрачность",
    metaDescription:
      "Откуда SigmaCV берёт данные вашего резюме, как решает, что включить, как часто обновляется опубликованное резюме и что он регистрирует — по умолчанию ничего.",
    heading: "Прозрачность",
    intro:
      "SigmaCV формирует ваше резюме из открытых исследовательских баз данных и честно сообщает, откуда именно взята каждая запись, как он определяет, что принадлежит вам, и что он хранит о вас. Если коротко: по умолчанию он не регистрирует ничего о том, как вы им пользуетесь.",
    sourcesHeading: "Откуда берутся данные вашего резюме",
    sourcesLead:
      "Всё это — открытые, общедоступные источники. SigmaCV читает из них от вашего имени и никогда не записывает в них обратно:",
    srcPublications:
      "ваши публикации с библиографическими метаданными и нормированными по области показателями.",
    srcIdentity:
      "ваш подтверждённый идентификатор автора, названия организаций и ссылки на публичные профили.",
    srcOutputs:
      "наборы данных, программное обеспечение и материалы конференций, связанные с вашим идентификатором.",
    srcGrants: "финансирование и гранты.",
    srcTrials: "клинические испытания, в которых вы указаны.",
    srcOther: "редакционные роли и патенты.",
    matchingHeading: "Как он определяет, что принадлежит вам",
    matchingBody:
      "Всё, что сопоставлено по уникальному идентификатору — вашему ORCID или DOI публикации — включается автоматически. Всё, что сопоставлено только по имени и организации (у некоторых фондов и реестров нет идентификатора), никогда не добавляется молча: оно помечается как кандидат на проверку, который вы подтверждаете или отклоняете. Ваше собственное имя выделяется по идентификатору, а не по совпадению текста имени.",
    refreshHeading: "Как часто оно обновляется",
    refreshBody:
      "Ваше рабочее резюме обновляется при каждой повторной синхронизации. Резюме, опубликованное как «живая» страница, автоматически повторно синхронизируется из источников по регулярному расписанию, поэтому остаётся актуальным без каких-либо действий с вашей стороны — и вы можете запустить обновление сами в любой момент.",
    refreshSnapshot:
      "Один источник не обновляется в реальном времени. Редакционные роли берутся из Open Editors Plus — набора данных, собранного с сайтов самих журналов; примерная дата сбора версии, которую использует SigmaCV, — {date}, а новая загружается примерно раз в год. Редакционная роль, начавшаяся позже, появится только в следующей версии, а завершившаяся будет отображаться до её выхода. Вы можете в любой момент самостоятельно добавить или скрыть роль.",
    logHeading: "Что мы регистрируем",
    logBody:
      "По умолчанию — ничего о том, как вы пользуетесь приложением. Регистрация для исследований необязательна: она служит исследованию по разрешению неоднозначности авторов и составу резюме, одобренному этическим комитетом (IRB), и записывает что-либо только после вашего явного согласия. Аналитика сайта не использует cookie, является собственной и только агрегированной — она никогда не профилирует отдельных людей.",
    controlHeading: "Ваш контроль",
    controlBody:
      "Вы выбираете, что публикуется, поле за полем. Вы можете в любой момент экспортировать все свои данные, а удаление учётной записи их стирает. Выбор отображения (что показывать, что скрыть как «не моё») принадлежит вам и остаётся локальным для вашего резюме; если вы участвуете в исследовании, он также записывается для него.",
    more: "Прочитайте полную политику конфиденциальности и стандарты, которым мы следуем, или изучите исходный код на GitHub:",
    navLabel: "Прозрачность",
    backLink: "← Назад к SigmaCV",
  },
};

/** Localized "Transparency" page copy (falls back to English). */
export function transparencyStrings(locale: string): TransparencyStrings {
  return TRANSPARENCY_I18N[asLocale(locale)];
}
