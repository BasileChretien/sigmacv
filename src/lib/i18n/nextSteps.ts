import { asLocale, type Locale } from "./index";

/**
 * Copy for the first-visit "next steps" card in the editor: what to do with a
 * freshly imported CV, in three steps. The check step names only what needs a
 * decision (`checkFlagged`) and says so when nothing does (`checkClear`): it
 * never asks a researcher to re-confirm sound work. Publishing is not a step:
 * it stays a choice, offered after an export. Non-English strings are
 * machine-drafted; flag for native review.
 */
export interface NextStepsStrings {
  title: string;
  checkTitle: string;
  /** `{n}` is the number of entries awaiting a decision. */
  checkFlagged: string;
  /** `{notMine}` is the editor's own label for that action. */
  checkClear: string;
  checkCta: string;
  designTitle: string;
  designBody: string;
  /** `{design}` is the editor's own name for that tab. */
  designCta: string;
  exportTitle: string;
  exportBody: string;
  exportCta: string;
  dismiss: string;
}

const NEXT_STEPS_I18N: Record<Locale, NextStepsStrings> = {
  "en-US": {
    title: "Your CV is filled in. Three steps to finish it",
    checkTitle: "Check the list",
    checkFlagged: "Points that need your decision: {n}.",
    checkClear: "Nothing stands out. If an entry isn’t yours, mark it “{notMine}” to hide it.",
    checkCta: "See my entries",
    designTitle: "Choose a layout",
    designBody: "Pick a design, or a funder’s format.",
    designCta: "Open {design}",
    exportTitle: "Download it",
    exportBody: "PDF, Word, LaTeX and other formats.",
    exportCta: "Go to download",
    dismiss: "Close",
  },
  "zh-CN": {
    title: "您的简历已填好，只需三步即可完成",
    checkTitle: "检查列表",
    checkFlagged: "需要您决定的事项：{n}。",
    checkClear: "没有发现异常。如果某个条目不是您的，请标记为“{notMine}”将其隐藏。",
    checkCta: "查看我的条目",
    designTitle: "选择版式",
    designBody: "选择一种设计，或资助机构的格式。",
    designCta: "打开“{design}”",
    exportTitle: "下载",
    exportBody: "PDF、Word、LaTeX 及其他格式。",
    exportCta: "前往下载",
    dismiss: "关闭",
  },
  "es-ES": {
    title: "Tu CV ya está completado. Tres pasos para terminarlo",
    checkTitle: "Revisa la lista",
    checkFlagged: "Puntos que requieren tu decisión: {n}.",
    checkClear:
      "Nada llama la atención. Si una entrada no es tuya, márcala como «{notMine}» para ocultarla.",
    checkCta: "Ver mis entradas",
    designTitle: "Elige un formato",
    designBody: "Escoge un diseño o el formato de un financiador.",
    designCta: "Abrir {design}",
    exportTitle: "Descárgalo",
    exportBody: "PDF, Word, LaTeX y otros formatos.",
    exportCta: "Ir a la descarga",
    dismiss: "Cerrar",
  },
  "fr-FR": {
    title: "Votre CV est rempli. Trois étapes pour le terminer",
    checkTitle: "Vérifiez la liste",
    checkFlagged: "Points qui demandent votre décision : {n}.",
    checkClear:
      "Rien à signaler. Si une entrée n’est pas de vous, marquez-la « {notMine} » pour la masquer.",
    checkCta: "Voir mes entrées",
    designTitle: "Choisissez une mise en page",
    designBody: "Prenez un modèle, ou le format d’un financeur.",
    designCta: "Ouvrir {design}",
    exportTitle: "Téléchargez-le",
    exportBody: "PDF, Word, LaTeX et d’autres formats.",
    exportCta: "Aller au téléchargement",
    dismiss: "Fermer",
  },
  "de-DE": {
    title: "Ihr Lebenslauf ist ausgefüllt. Drei Schritte bis zur Fertigstellung",
    checkTitle: "Liste prüfen",
    checkFlagged: "Punkte, die Ihre Entscheidung brauchen: {n}.",
    checkClear:
      "Nichts fällt auf. Wenn ein Eintrag nicht von Ihnen ist, markieren Sie ihn als „{notMine}“, um ihn auszublenden.",
    checkCta: "Meine Einträge ansehen",
    designTitle: "Layout wählen",
    designBody: "Wählen Sie ein Design oder das Format eines Förderers.",
    designCta: "{design} öffnen",
    exportTitle: "Herunterladen",
    exportBody: "PDF, Word, LaTeX und weitere Formate.",
    exportCta: "Zum Download",
    dismiss: "Schließen",
  },
  "ja-JP": {
    title: "CVの入力が済みました。あと3ステップで完成です",
    checkTitle: "一覧を確認",
    checkFlagged: "判断が必要な項目：{n}件。",
    checkClear:
      "気になる点はありません。ご自身のものでない項目は「{notMine}」にすると非表示になります。",
    checkCta: "項目を見る",
    designTitle: "レイアウトを選ぶ",
    designBody: "デザイン、または助成機関の書式を選べます。",
    designCta: "「{design}」を開く",
    exportTitle: "ダウンロード",
    exportBody: "PDF、Word、LaTeX などの形式。",
    exportCta: "ダウンロードへ",
    dismiss: "閉じる",
  },
  "pt-BR": {
    title: "Seu CV está preenchido. Três passos para concluí-lo",
    checkTitle: "Confira a lista",
    checkFlagged: "Pontos que precisam da sua decisão: {n}.",
    checkClear:
      "Nada chama a atenção. Se um item não for seu, marque-o como “{notMine}” para ocultá-lo.",
    checkCta: "Ver meus itens",
    designTitle: "Escolha um layout",
    designBody: "Selecione um design ou o formato de uma agência de fomento.",
    designCta: "Abrir {design}",
    exportTitle: "Baixe-o",
    exportBody: "PDF, Word, LaTeX e outros formatos.",
    exportCta: "Ir para o download",
    dismiss: "Fechar",
  },
  "it-IT": {
    title: "Il tuo CV è compilato. Tre passaggi per completarlo",
    checkTitle: "Controlla l’elenco",
    checkFlagged: "Punti che richiedono una tua decisione: {n}.",
    checkClear:
      "Nulla da segnalare. Se una voce non è tua, contrassegnala come “{notMine}” per nasconderla.",
    checkCta: "Vedi le mie voci",
    designTitle: "Scegli un layout",
    designBody: "Scegli un design o il formato di un ente finanziatore.",
    designCta: "Apri {design}",
    exportTitle: "Scaricalo",
    exportBody: "PDF, Word, LaTeX e altri formati.",
    exportCta: "Vai al download",
    dismiss: "Chiudi",
  },
  "ko-KR": {
    title: "CV가 채워졌습니다. 세 단계면 완성됩니다",
    checkTitle: "목록 확인",
    checkFlagged: "결정이 필요한 항목: {n}개.",
    checkClear:
      "특이 사항이 없습니다. 본인의 것이 아닌 항목은 “{notMine}”으로 표시하면 숨겨집니다.",
    checkCta: "내 항목 보기",
    designTitle: "레이아웃 선택",
    designBody: "디자인이나 연구비 지원 기관의 양식을 고르세요.",
    designCta: "{design} 열기",
    exportTitle: "다운로드",
    exportBody: "PDF, Word, LaTeX 및 기타 형식.",
    exportCta: "다운로드로 이동",
    dismiss: "닫기",
  },
  "ru-RU": {
    title: "Ваше CV заполнено. Осталось три шага",
    checkTitle: "Проверьте список",
    checkFlagged: "Требуют вашего решения: {n}.",
    checkClear:
      "Ничего подозрительного нет. Если запись не ваша, отметьте её «{notMine}», и она будет скрыта.",
    checkCta: "Мои записи",
    designTitle: "Выберите макет",
    designBody: "Выберите дизайн или формат фонда.",
    designCta: "Открыть «{design}»",
    exportTitle: "Скачайте",
    exportBody: "PDF, Word, LaTeX и другие форматы.",
    exportCta: "К скачиванию",
    dismiss: "Закрыть",
  },
};

export function nextStepsStrings(locale: string): NextStepsStrings {
  return NEXT_STEPS_I18N[asLocale(locale)];
}
