import { asLocale, type Locale } from "./index";

/**
 * Copy for the editor's one-time offer of the email updates (off by default).
 * Two plain answers of equal weight; the terms (how often, how to stop) are the
 * account menu's own sentence, `dgHint` in workspaceUi.ts, so they cannot drift.
 * Non-English strings are machine-drafted; flag for native review.
 */
export interface DigestPromptStrings {
  title: string;
  yes: string;
  no: string;
  /** Shown once turned on, above the address field. */
  on: string;
  close: string;
}

const DIGEST_PROMPT: Record<Locale, DigestPromptStrings> = {
  "en-US": {
    title: "Get an email when new publications are found?",
    yes: "Email me",
    no: "No, thanks",
    on: "Email updates are on. You can turn them off in the account menu.",
    close: "Close",
  },
  "zh-CN": {
    title: "发现新的发表成果时，是否通过邮件通知您？",
    yes: "通过邮件通知我",
    no: "不用了",
    on: "邮件通知已开启，可在账户菜单中关闭。",
    close: "关闭",
  },
  "es-ES": {
    title: "¿Quiere recibir un correo cuando se encuentren nuevas publicaciones?",
    yes: "Avisarme por correo",
    no: "No, gracias",
    on: "Los avisos por correo están activados. Puede desactivarlos en el menú de la cuenta.",
    close: "Cerrar",
  },
  "fr-FR": {
    title: "Recevoir un e-mail quand de nouvelles publications sont trouvées ?",
    yes: "Oui, par e-mail",
    no: "Non merci",
    on: "Les alertes e-mail sont activées. Vous pouvez les désactiver dans le menu du compte.",
    close: "Fermer",
  },
  "de-DE": {
    title: "Eine E-Mail erhalten, wenn neue Publikationen gefunden werden?",
    yes: "Per E-Mail informieren",
    no: "Nein, danke",
    on: "Die E-Mail-Updates sind eingeschaltet. Sie können sie im Kontomenü ausschalten.",
    close: "Schließen",
  },
  "ja-JP": {
    title: "新しい業績が見つかったとき、メールでお知らせを受け取りますか？",
    yes: "メールで受け取る",
    no: "受け取らない",
    on: "メール通知はオンです。アカウントメニューでオフにできます。",
    close: "閉じる",
  },
  "pt-BR": {
    title: "Receber um e-mail quando novas publicações forem encontradas?",
    yes: "Avisar por e-mail",
    no: "Não, obrigado",
    on: "Os avisos por e-mail estão ativados. Você pode desativá-los no menu da conta.",
    close: "Fechar",
  },
  "it-IT": {
    title: "Vuoi ricevere un’e-mail quando vengono trovate nuove pubblicazioni?",
    yes: "Avvisami via e-mail",
    no: "No, grazie",
    on: "Gli avvisi e-mail sono attivi. Puoi disattivarli nel menu dell’account.",
    close: "Chiudi",
  },
  "ko-KR": {
    title: "새 출판물이 발견되면 이메일로 알려 드릴까요?",
    yes: "이메일로 받기",
    no: "받지 않기",
    on: "이메일 알림이 켜졌습니다. 계정 메뉴에서 끌 수 있습니다.",
    close: "닫기",
  },
  "ru-RU": {
    title: "Присылать письмо, когда найдены новые публикации?",
    yes: "Присылать",
    no: "Нет, спасибо",
    on: "Почтовые уведомления включены. Отключить их можно в меню аккаунта.",
    close: "Закрыть",
  },
};

/** Prompt strings for a locale (falls back to en-US). */
export function digestPromptStrings(locale: string): DigestPromptStrings {
  return DIGEST_PROMPT[asLocale(locale)];
}
