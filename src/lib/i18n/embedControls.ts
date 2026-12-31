import { asLocale, type Locale } from "./index";

/**
 * Copy for the Publish menu's "let other websites show a section" controls: a
 * consent of its own, off by default, with the websites it covers and the code
 * to paste. Ten locales, typed so a missing translation is a compile error.
 */
export interface EmbedControlsStrings {
  allow: string;
  /** What a "yes" shows and does, readable before the switch is turned on. */
  body: string;
  websites: string;
  onlyListed: string;
  anyWebsite: string;
  /** "{n}" is the most websites the list may hold. */
  listLabel: string;
  saveList: string;
  saved: string;
  /** The switch is on and no website is listed: nobody can show the section yet. */
  noneYet: string;
  /** "{site}" is the line as typed. */
  notAWebsite: string;
  /** "{n}" is the most websites the list may hold. */
  tooMany: string;
  section: string;
  /** The public page shows neither publications nor a written section. */
  noSection: string;
  howMany: string;
  all: string;
  /** "{n}" is a number of publications. */
  first: string;
  code: string;
  copy: string;
  copied: string;
  /** Opens what visitors of the other website will see, in a new tab. */
  open: string;
}

const EMBED_CONTROLS_I18N: Record<Locale, EmbedControlsStrings> = {
  "en-US": {
    allow: "Let other websites show a section of my CV",
    body: "For a staff page or a lab website. It shows only what your public page shows, without your contact details, photo or overall metrics. Visitors of that website connect to SigmaCV.",
    websites: "Which websites",
    onlyListed: "Only the ones I list",
    anyWebsite: "Any website",
    listLabel: "One address per line, {n} at most",
    saveList: "Save the list",
    saved: "List saved.",
    noneYet: "Add at least one website and save the list. Until then, none can show your CV.",
    notAWebsite: "This is not an https:// website address: {site}",
    tooMany: "List {n} websites at most.",
    section: "Section to show",
    noSection: "Your public page has no publications or written section to show yet.",
    howMany: "How many publications",
    all: "All",
    first: "The first {n}, in my CV's order",
    code: "Code to paste in the website",
    copy: "Copy the code",
    copied: "Code copied.",
    open: "See what visitors will see",
  },
  "zh-CN": {
    allow: "允许其他网站展示我简历中的一个部分",
    body: "适用于院系个人主页或实验室网站。只展示你公开页面上已有的内容，不包含联系方式、照片和总体指标。该网站的访问者会连接到 SigmaCV。",
    websites: "哪些网站",
    onlyListed: "仅限我列出的网站",
    anyWebsite: "任何网站",
    listLabel: "每行一个网址，最多 {n} 个",
    saveList: "保存列表",
    saved: "列表已保存。",
    noneYet: "请至少添加一个网站并保存列表。在此之前，任何网站都无法展示你的简历。",
    notAWebsite: "这不是有效的 https:// 网址：{site}",
    tooMany: "最多列出 {n} 个网站。",
    section: "要展示的部分",
    noSection: "你的公开页面目前没有可展示的论文或文字部分。",
    howMany: "展示多少篇论文",
    all: "全部",
    first: "前 {n} 篇，按我简历中的顺序",
    code: "粘贴到网站中的代码",
    copy: "复制代码",
    copied: "代码已复制。",
    open: "查看访问者将看到的内容",
  },
  "es-ES": {
    allow: "Permitir que otros sitios web muestren una sección de mi CV",
    body: "Para una página de personal o la web de un laboratorio. Muestra solo lo que ya muestra tu página pública, sin tus datos de contacto, foto ni métricas globales. Quienes visitan ese sitio web se conectan a SigmaCV.",
    websites: "Qué sitios web",
    onlyListed: "Solo los que indico",
    anyWebsite: "Cualquier sitio web",
    listLabel: "Una dirección por línea, {n} como máximo",
    saveList: "Guardar la lista",
    saved: "Lista guardada.",
    noneYet:
      "Añade al menos un sitio web y guarda la lista. Hasta entonces, ninguno puede mostrar tu CV.",
    notAWebsite: "Esto no es la dirección https:// de un sitio web: {site}",
    tooMany: "Indica {n} sitios web como máximo.",
    section: "Sección que se muestra",
    noSection: "Tu página pública aún no tiene publicaciones ni secciones de texto que mostrar.",
    howMany: "Cuántas publicaciones",
    all: "Todas",
    first: "Las {n} primeras, en el orden de mi CV",
    code: "Código para pegar en el sitio web",
    copy: "Copiar el código",
    copied: "Código copiado.",
    open: "Ver lo que verán los visitantes",
  },
  "fr-FR": {
    allow: "Autoriser d'autres sites web à afficher une section de mon CV",
    body: "Pour une page de personnel ou le site d'un laboratoire. N'affiche que ce que montre déjà votre page publique, sans vos coordonnées, votre photo ni vos indicateurs globaux. Les visiteurs de ce site se connectent à SigmaCV.",
    websites: "Quels sites web",
    onlyListed: "Seulement ceux que j'indique",
    anyWebsite: "N'importe quel site web",
    listLabel: "Une adresse par ligne, {n} au maximum",
    saveList: "Enregistrer la liste",
    saved: "Liste enregistrée.",
    noneYet:
      "Ajoutez au moins un site web et enregistrez la liste. D'ici là, aucun ne peut afficher votre CV.",
    notAWebsite: "Ceci n'est pas l'adresse https:// d'un site web : {site}",
    tooMany: "Indiquez {n} sites web au maximum.",
    section: "Section à afficher",
    noSection:
      "Votre page publique n'a pas encore de publications ni de section rédigée à afficher.",
    howMany: "Combien de publications",
    all: "Toutes",
    first: "Les {n} premières, dans l'ordre de mon CV",
    code: "Code à coller dans le site web",
    copy: "Copier le code",
    copied: "Code copié.",
    open: "Voir ce que verront les visiteurs",
  },
  "de-DE": {
    allow: "Anderen Websites erlauben, einen Abschnitt meines Lebenslaufs zu zeigen",
    body: "Für eine Personalseite oder die Website einer Arbeitsgruppe. Gezeigt wird nur, was Ihre öffentliche Seite bereits zeigt, ohne Kontaktdaten, Foto oder Gesamtkennzahlen. Wer diese Website besucht, stellt eine Verbindung zu SigmaCV her.",
    websites: "Welche Websites",
    onlyListed: "Nur die von mir aufgeführten",
    anyWebsite: "Jede Website",
    listLabel: "Eine Adresse pro Zeile, höchstens {n}",
    saveList: "Liste speichern",
    saved: "Liste gespeichert.",
    noneYet:
      "Fügen Sie mindestens eine Website hinzu und speichern Sie die Liste. Bis dahin kann keine Ihren Lebenslauf zeigen.",
    notAWebsite: "Das ist keine https://-Adresse einer Website: {site}",
    tooMany: "Führen Sie höchstens {n} Websites auf.",
    section: "Gezeigter Abschnitt",
    noSection:
      "Ihre öffentliche Seite enthält noch keine Publikationen und keinen Textabschnitt, der gezeigt werden kann.",
    howMany: "Wie viele Publikationen",
    all: "Alle",
    first: "Die ersten {n}, in der Reihenfolge meines Lebenslaufs",
    code: "Code zum Einfügen in die Website",
    copy: "Code kopieren",
    copied: "Code kopiert.",
    open: "Ansehen, was Besucher sehen werden",
  },
  "ja-JP": {
    allow: "他のウェブサイトに CV の一つのセクションの表示を許可する",
    body: "教員紹介ページや研究室のウェブサイト向けです。公開ページに表示している内容だけを示し、連絡先、写真、全体の指標は含みません。そのサイトの閲覧者は SigmaCV に接続します。",
    websites: "許可するウェブサイト",
    onlyListed: "自分が指定したサイトのみ",
    anyWebsite: "すべてのウェブサイト",
    listLabel: "1 行に 1 つのアドレス、最大 {n} 件",
    saveList: "リストを保存",
    saved: "リストを保存しました。",
    noneYet:
      "ウェブサイトを 1 つ以上追加してリストを保存してください。それまでは、どのサイトもあなたの CV を表示できません。",
    notAWebsite: "https:// で始まるウェブサイトのアドレスではありません：{site}",
    tooMany: "指定できるウェブサイトは最大 {n} 件です。",
    section: "表示するセクション",
    noSection: "公開ページに、表示できる論文や文章のセクションがまだありません。",
    howMany: "表示する論文の数",
    all: "すべて",
    first: "先頭の {n} 件（CV の順）",
    code: "ウェブサイトに貼り付けるコード",
    copy: "コードをコピー",
    copied: "コードをコピーしました。",
    open: "閲覧者に見える内容を確認",
  },
  "pt-BR": {
    allow: "Permitir que outros sites mostrem uma seção do meu CV",
    body: "Para uma página de equipe ou o site de um laboratório. Mostra apenas o que a sua página pública já mostra, sem seus dados de contato, foto ou métricas gerais. Quem visita esse site se conecta ao SigmaCV.",
    websites: "Quais sites",
    onlyListed: "Somente os que eu listar",
    anyWebsite: "Qualquer site",
    listLabel: "Um endereço por linha, no máximo {n}",
    saveList: "Salvar a lista",
    saved: "Lista salva.",
    noneYet: "Adicione pelo menos um site e salve a lista. Até lá, nenhum pode mostrar o seu CV.",
    notAWebsite: "Isto não é o endereço https:// de um site: {site}",
    tooMany: "Liste no máximo {n} sites.",
    section: "Seção a mostrar",
    noSection: "Sua página pública ainda não tem publicações nem seção de texto para mostrar.",
    howMany: "Quantas publicações",
    all: "Todas",
    first: "As {n} primeiras, na ordem do meu CV",
    code: "Código para colar no site",
    copy: "Copiar o código",
    copied: "Código copiado.",
    open: "Ver o que os visitantes verão",
  },
  "it-IT": {
    allow: "Permetti ad altri siti web di mostrare una sezione del mio CV",
    body: "Per una pagina del personale o il sito di un laboratorio. Mostra solo ciò che la tua pagina pubblica già mostra, senza i tuoi contatti, la foto o le metriche complessive. Chi visita quel sito si connette a SigmaCV.",
    websites: "Quali siti web",
    onlyListed: "Solo quelli che indico",
    anyWebsite: "Qualsiasi sito web",
    listLabel: "Un indirizzo per riga, al massimo {n}",
    saveList: "Salva l'elenco",
    saved: "Elenco salvato.",
    noneYet:
      "Aggiungi almeno un sito web e salva l'elenco. Fino ad allora nessuno può mostrare il tuo CV.",
    notAWebsite: "Questo non è l'indirizzo https:// di un sito web: {site}",
    tooMany: "Indica al massimo {n} siti web.",
    section: "Sezione da mostrare",
    noSection: "La tua pagina pubblica non ha ancora pubblicazioni o sezioni di testo da mostrare.",
    howMany: "Quante pubblicazioni",
    all: "Tutte",
    first: "Le prime {n}, nell'ordine del mio CV",
    code: "Codice da incollare nel sito web",
    copy: "Copia il codice",
    copied: "Codice copiato.",
    open: "Guarda che cosa vedranno i visitatori",
  },
  "ko-KR": {
    allow: "다른 웹사이트가 내 CV의 한 섹션을 표시하도록 허용",
    body: "교직원 페이지나 연구실 웹사이트에 사용합니다. 공개 페이지에 이미 표시된 내용만 보여 주며 연락처, 사진, 전체 지표는 포함하지 않습니다. 해당 웹사이트의 방문자는 SigmaCV에 연결됩니다.",
    websites: "허용할 웹사이트",
    onlyListed: "내가 지정한 웹사이트만",
    anyWebsite: "모든 웹사이트",
    listLabel: "한 줄에 주소 하나, 최대 {n}개",
    saveList: "목록 저장",
    saved: "목록을 저장했습니다.",
    noneYet:
      "웹사이트를 하나 이상 추가하고 목록을 저장하세요. 그전에는 어떤 웹사이트도 CV를 표시할 수 없습니다.",
    notAWebsite: "https:// 웹사이트 주소가 아닙니다: {site}",
    tooMany: "웹사이트는 최대 {n}개까지 지정할 수 있습니다.",
    section: "표시할 섹션",
    noSection: "공개 페이지에 표시할 논문이나 글 섹션이 아직 없습니다.",
    howMany: "표시할 논문 수",
    all: "전체",
    first: "처음 {n}편, 내 CV 순서대로",
    code: "웹사이트에 붙여 넣을 코드",
    copy: "코드 복사",
    copied: "코드를 복사했습니다.",
    open: "방문자에게 보이는 내용 확인",
  },
  "ru-RU": {
    allow: "Разрешить другим сайтам показывать раздел моего резюме",
    body: "Для страницы сотрудника или сайта лаборатории. Показывается только то, что уже есть на вашей публичной странице, без контактных данных, фотографии и общих показателей. Посетители этого сайта подключаются к SigmaCV.",
    websites: "Какие сайты",
    onlyListed: "Только указанные мной",
    anyWebsite: "Любой сайт",
    listLabel: "По одному адресу в строке, не более {n}",
    saveList: "Сохранить список",
    saved: "Список сохранён.",
    noneYet:
      "Добавьте хотя бы один сайт и сохраните список. До этого ни один сайт не может показывать ваше резюме.",
    notAWebsite: "Это не адрес сайта с https://: {site}",
    tooMany: "Можно указать не более {n} сайтов.",
    section: "Какой раздел показывать",
    noSection:
      "На вашей публичной странице пока нет публикаций или текстового раздела, которые можно показать.",
    howMany: "Сколько публикаций",
    all: "Все",
    first: "Первые {n}, в порядке моего резюме",
    code: "Код для вставки на сайт",
    copy: "Скопировать код",
    copied: "Код скопирован.",
    open: "Посмотреть, что увидят посетители",
  },
};

export function embedControlsStrings(locale: string | undefined): EmbedControlsStrings {
  return EMBED_CONTROLS_I18N[asLocale(locale)];
}
