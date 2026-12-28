import { asLocale, type Locale } from "./index";

/**
 * Strings for the opt-in re-sync digest email (plain text). Same typed-record
 * contract as the other dictionaries: a missing locale is a compile error.
 * `{n}` is substituted at the call site. Greetings deliberately carry NO name
 * (data minimization + name-order pitfalls across locales).
 */
export interface DigestEmailStrings {
  /** Subject; {n} = number of new entries. Counts stand apart from the noun in
   *  every count line, so no language needs plural forms. */
  dgSubject: string;
  dgGreeting: string;
  dgIntro: string;
  /** Entries now on the CV, which ask nothing of the owner; {n} substituted. */
  dgAdded: string;
  /** Entries carrying a review flag, which wait for a decision; {n} substituted. */
  dgReview: string;
  /** Continuation line under the (capped) title list. */
  dgMore: string;
  /** Public-page link (only when the CV is published); the /p/ URL follows. */
  dgViewPage: string;
  /** Editor link when nothing waits for a decision; the URL follows. */
  dgCta: string;
  /** Editor link when something does; the URL follows. */
  dgCtaReview: string;
  /** Why the person receives this, and how often. */
  dgWhy: string;
  /** Unsubscribe lead-in; the URL follows on its own line. */
  dgUnsub: string;
  // ── Contact-email confirmation (double opt-in) ─────────────────────────────
  ceSubject: string;
  /** Lead-in; the confirmation URL follows on its own line. */
  ceIntro: string;
  ceIgnore: string;
  // ── The pages the mailed links land on ─────────────────────────────────────
  /** Asked when the unsubscribe link is opened; nothing is off until the button is pressed. */
  unAsk: string;
  unButton: string;
  unDone: string;
  unInvalid: string;
  ceDone: string;
  ceInvalid: string;
  linkBusy: string;
}

const DIGEST_EMAIL: Record<Locale, DigestEmailStrings> = {
  "en-US": {
    dgGreeting: "Hello,",
    dgMore: "…and {n} more",
    dgViewPage: "See it on your living public page:",
    dgUnsub: "Stop these emails:",
    ceSubject: "SigmaCV: confirm your notification email",
    ceIntro: "Click the link below to confirm this address for your re-sync digest emails:",
    ceIgnore: "If you didn't request this, just ignore this email — nothing will be sent.",
    dgSubject: "SigmaCV: new entries found for your CV ({n})",
    dgIntro: "SigmaCV checked the open sources for you and found new entries for your CV.",
    dgAdded: "Added to your CV automatically, nothing to do: {n}",
    dgReview: "Waiting for your decision: {n}",
    dgCta: "Open your CV in the editor:",
    dgCtaReview: "Decide on them in the editor:",
    dgWhy:
      "You asked for these emails. They come at most once a month, and only when something new was found.",
    unAsk: "Turn off the email updates? You will not receive any more of them.",
    unButton: "Turn off the email updates",
    unDone: "The email updates are off. You will not receive any more of them.",
    unInvalid: "This unsubscribe link is not valid.",
    ceDone: "Your address is confirmed. The email updates will be sent to it.",
    ceInvalid: "This confirmation link is not valid or has expired.",
    linkBusy: "Too many requests. Please try again later.",
  },
  "zh-CN": {
    dgGreeting: "您好，",
    dgMore: "……另有 {n} 条",
    dgViewPage: "在您的动态公开页面查看：",
    dgUnsub: "停止接收此类邮件：",
    ceSubject: "SigmaCV：请确认您的通知邮箱",
    ceIntro: "请点击下方链接，确认使用此邮箱接收邮件通知：",
    ceIgnore: "如果这不是您本人操作，请忽略此邮件，我们不会发送任何内容。",
    dgSubject: "SigmaCV：为您的简历找到新条目（{n}）",
    dgIntro: "SigmaCV 已为您检查开放数据源，并为您的简历找到了新条目。",
    dgAdded: "已自动加入您的简历，无需操作：{n}",
    dgReview: "等待您决定：{n}",
    dgCta: "在编辑器中打开您的简历：",
    dgCtaReview: "请在编辑器中作出决定：",
    dgWhy: "您订阅了这些邮件。每月最多一封，且仅在发现新内容时发送。",
    unAsk: "要关闭邮件通知吗？关闭后，您将不再收到此类邮件。",
    unButton: "关闭邮件通知",
    unDone: "邮件通知已关闭，您不会再收到此类邮件。",
    unInvalid: "此退订链接无效。",
    ceDone: "您的邮箱已确认，邮件通知将发送到该地址。",
    ceInvalid: "此确认链接无效或已过期。",
    linkBusy: "请求过多，请稍后再试。",
  },
  "es-ES": {
    dgGreeting: "Hola:",
    dgMore: "…y {n} más",
    dgViewPage: "Véalas en su página pública dinámica:",
    dgUnsub: "Dejar de recibir estos correos:",
    ceSubject: "SigmaCV: confirme su correo de notificaciones",
    ceIntro:
      "Haga clic en el enlace siguiente para confirmar que desea recibir los avisos en esta dirección:",
    ceIgnore: "Si no lo solicitó, ignore este correo: no se enviará nada.",
    dgSubject: "SigmaCV: nuevas entradas encontradas para su CV ({n})",
    dgIntro:
      "SigmaCV ha consultado las fuentes abiertas por usted y ha encontrado nuevas entradas para su CV.",
    dgAdded: "Añadidas a su CV automáticamente, no tiene que hacer nada: {n}",
    dgReview: "A la espera de su decisión: {n}",
    dgCta: "Abra su CV en el editor:",
    dgCtaReview: "Decida sobre ellas en el editor:",
    dgWhy:
      "Usted pidió estos correos. Llegan como máximo una vez al mes y solo si se ha encontrado algo nuevo.",
    unAsk: "¿Desea desactivar los avisos por correo? No recibirá ninguno más.",
    unButton: "Desactivar los avisos",
    unDone: "Los avisos por correo están desactivados. No recibirá ninguno más.",
    unInvalid: "Este enlace de baja no es válido.",
    ceDone: "Su dirección está confirmada. Los avisos por correo se enviarán a ella.",
    ceInvalid: "Este enlace de confirmación no es válido o ha caducado.",
    linkBusy: "Demasiadas solicitudes. Inténtelo de nuevo más tarde.",
  },
  "fr-FR": {
    dgGreeting: "Bonjour,",
    dgMore: "…et {n} de plus",
    dgViewPage: "Voyez-les sur votre page publique vivante :",
    dgUnsub: "Ne plus recevoir ces e-mails :",
    ceSubject: "SigmaCV : confirmez votre adresse de notification",
    ceIntro:
      "Cliquez sur le lien ci-dessous pour confirmer cette adresse pour les e-mails de synthèse :",
    ceIgnore:
      "Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail — rien ne sera envoyé.",
    dgSubject: "SigmaCV : nouvelles entrées trouvées pour votre CV ({n})",
    dgIntro:
      "SigmaCV a consulté les sources ouvertes pour vous et a trouvé de nouvelles entrées pour votre CV.",
    dgAdded: "Ajoutées automatiquement à votre CV, aucune action requise : {n}",
    dgReview: "En attente de votre décision : {n}",
    dgCta: "Ouvrez votre CV dans l’éditeur :",
    dgCtaReview: "Décidez dans l’éditeur :",
    dgWhy:
      "Vous avez demandé ces e-mails. Ils arrivent au plus une fois par mois, et seulement si du nouveau a été trouvé.",
    unAsk: "Désactiver les alertes e-mail ? Vous n’en recevrez plus.",
    unButton: "Désactiver les alertes",
    unDone: "Les alertes e-mail sont désactivées. Vous n’en recevrez plus.",
    unInvalid: "Ce lien de désinscription n’est pas valide.",
    ceDone: "Votre adresse est confirmée. Les alertes e-mail y seront envoyées.",
    ceInvalid: "Ce lien de confirmation n’est pas valide ou a expiré.",
    linkBusy: "Trop de requêtes. Réessayez plus tard.",
  },
  "de-DE": {
    dgGreeting: "Guten Tag,",
    dgMore: "…und {n} weitere",
    dgViewPage: "Sehen Sie es auf Ihrer lebenden öffentlichen Seite:",
    dgUnsub: "Diese E-Mails abbestellen:",
    ceSubject: "SigmaCV: Bestätigen Sie Ihre Benachrichtigungsadresse",
    ceIntro:
      "Klicken Sie auf den Link unten, um diese Adresse für die E-Mail-Updates zu bestätigen:",
    ceIgnore:
      "Falls Sie das nicht angefordert haben, ignorieren Sie diese E-Mail — es wird nichts gesendet.",
    dgSubject: "SigmaCV: neue Einträge für Ihren CV gefunden ({n})",
    dgIntro:
      "SigmaCV hat die offenen Quellen für Sie geprüft und neue Einträge für Ihren CV gefunden.",
    dgAdded: "Automatisch in Ihren CV aufgenommen, nichts zu tun: {n}",
    dgReview: "Warten auf Ihre Entscheidung: {n}",
    dgCta: "Öffnen Sie Ihren CV im Editor:",
    dgCtaReview: "Entscheiden Sie im Editor:",
    dgWhy:
      "Sie haben diese E-Mails angefordert. Sie kommen höchstens einmal im Monat und nur, wenn etwas Neues gefunden wurde.",
    unAsk: "Möchten Sie die E-Mail-Updates ausschalten? Sie erhalten dann keine weiteren.",
    unButton: "E-Mail-Updates ausschalten",
    unDone: "Die E-Mail-Updates sind ausgeschaltet. Sie erhalten keine weiteren.",
    unInvalid: "Dieser Abmeldelink ist ungültig.",
    ceDone: "Ihre Adresse ist bestätigt. Die E-Mail-Updates werden dorthin gesendet.",
    ceInvalid: "Dieser Bestätigungslink ist ungültig oder abgelaufen.",
    linkBusy: "Zu viele Anfragen. Bitte versuchen Sie es später erneut.",
  },
  "ja-JP": {
    dgGreeting: "こんにちは。",
    dgMore: "…ほか {n} 件",
    dgViewPage: "公開中のライブページで確認：",
    dgUnsub: "このメールの配信を停止する：",
    ceSubject: "SigmaCV：通知用メールアドレスの確認",
    ceIntro:
      "同期ダイジェストの受信先としてこのアドレスを確認するには、以下のリンクをクリックしてください：",
    ceIgnore: "心当たりがない場合は、このメールを無視してください。何も送信されません。",
    dgSubject: "SigmaCV：CVの新しい項目が見つかりました（{n}件）",
    dgIntro: "SigmaCVが公開データを確認し、あなたのCVの新しい項目を見つけました。",
    dgAdded: "CVに自動で追加した項目（対応は不要です）：{n}件",
    dgReview: "あなたの判断が必要な項目：{n}件",
    dgCta: "エディタでCVを開く：",
    dgCtaReview: "エディタでご判断ください：",
    dgWhy:
      "このメールは、お申し込みいただいた方に送っています。新しい項目が見つかったときだけ、多くても月1通です。",
    unAsk: "メール通知を停止しますか？停止すると、このメールは届かなくなります。",
    unButton: "メール通知を停止する",
    unDone: "メール通知を停止しました。今後、このメールは届きません。",
    unInvalid: "この配信停止リンクは無効です。",
    ceDone: "アドレスを確認しました。メール通知はこのアドレスに届きます。",
    ceInvalid: "この確認リンクは無効か、有効期限が切れています。",
    linkBusy: "リクエストが多すぎます。しばらくしてからもう一度お試しください。",
  },
  "pt-BR": {
    dgGreeting: "Olá,",
    dgMore: "…e mais {n}",
    dgViewPage: "Veja na sua página pública dinâmica:",
    dgUnsub: "Parar de receber estes e-mails:",
    ceSubject: "SigmaCV: confirme seu e-mail de notificações",
    ceIntro: "Clique no link abaixo para confirmar que deseja receber os avisos neste endereço:",
    ceIgnore: "Se você não solicitou isso, ignore este e-mail — nada será enviado.",
    dgSubject: "SigmaCV: novos itens encontrados para o seu CV ({n})",
    dgIntro:
      "O SigmaCV consultou as fontes abertas para você e encontrou novos itens para o seu CV.",
    dgAdded: "Adicionados ao seu CV automaticamente, nenhuma ação necessária: {n}",
    dgReview: "Aguardando sua decisão: {n}",
    dgCta: "Abra seu CV no editor:",
    dgCtaReview: "Decida sobre eles no editor:",
    dgWhy:
      "Você pediu estes e-mails. Eles chegam no máximo uma vez por mês e só quando algo novo é encontrado.",
    unAsk: "Deseja desativar os avisos por e-mail? Você não receberá mais nenhum.",
    unButton: "Desativar os avisos",
    unDone: "Os avisos por e-mail estão desativados. Você não receberá mais nenhum.",
    unInvalid: "Este link de cancelamento não é válido.",
    ceDone: "Seu endereço está confirmado. Os avisos por e-mail serão enviados para ele.",
    ceInvalid: "Este link de confirmação não é válido ou expirou.",
    linkBusy: "Muitas solicitações. Tente novamente mais tarde.",
  },
  "it-IT": {
    dgGreeting: "Ciao,",
    dgMore: "…e altre {n}",
    dgViewPage: "Guardale sulla tua pagina pubblica dinamica:",
    dgUnsub: "Interrompi queste e-mail:",
    ceSubject: "SigmaCV: conferma la tua e-mail di notifica",
    ceIntro:
      "Fai clic sul link qui sotto per confermare questo indirizzo per i riepiloghi di sincronizzazione:",
    ceIgnore: "Se non l’hai richiesto, ignora questa e-mail: non verrà inviato nulla.",
    dgSubject: "SigmaCV: nuove voci trovate per il tuo CV ({n})",
    dgIntro: "SigmaCV ha consultato le fonti aperte per te e ha trovato nuove voci per il tuo CV.",
    dgAdded: "Aggiunte automaticamente al tuo CV, non devi fare nulla: {n}",
    dgReview: "In attesa di una tua decisione: {n}",
    dgCta: "Apri il tuo CV nell’editor:",
    dgCtaReview: "Decidi nell’editor:",
    dgWhy:
      "Hai chiesto tu queste e-mail. Arrivano al massimo una volta al mese e solo se è stato trovato qualcosa di nuovo.",
    unAsk: "Vuoi disattivare gli avvisi e-mail? Non ne riceverai altri.",
    unButton: "Disattiva gli avvisi",
    unDone: "Gli avvisi e-mail sono disattivati. Non ne riceverai altri.",
    unInvalid: "Questo link di disiscrizione non è valido.",
    ceDone: "Il tuo indirizzo è confermato. Gli avvisi e-mail saranno inviati lì.",
    ceInvalid: "Questo link di conferma non è valido o è scaduto.",
    linkBusy: "Troppe richieste. Riprova più tardi.",
  },
  "ko-KR": {
    dgGreeting: "안녕하세요.",
    dgMore: "…외 {n}건",
    dgViewPage: "공개된 라이브 페이지에서 확인하세요:",
    dgUnsub: "이 이메일 수신 중지:",
    ceSubject: "SigmaCV: 알림 이메일 확인",
    ceIntro: "동기화 다이제스트 수신 주소로 이 이메일을 확인하려면 아래 링크를 클릭하세요:",
    ceIgnore: "요청하지 않으셨다면 이 메일을 무시하세요. 아무것도 발송되지 않습니다.",
    dgSubject: "SigmaCV: CV의 새 항목을 찾았습니다({n}건)",
    dgIntro: "SigmaCV가 공개 데이터를 확인하여 CV의 새 항목을 찾았습니다.",
    dgAdded: "CV에 자동으로 추가된 항목(별도 조치 불필요): {n}건",
    dgReview: "결정이 필요한 항목: {n}건",
    dgCta: "편집기에서 CV 열기:",
    dgCtaReview: "편집기에서 결정하세요:",
    dgWhy: "직접 신청하신 이메일입니다. 새 항목이 발견된 경우에만 월 1회 이하로 발송됩니다.",
    unAsk: "이메일 알림을 끄시겠습니까? 끄면 더 이상 발송되지 않습니다.",
    unButton: "이메일 알림 끄기",
    unDone: "이메일 알림이 꺼졌습니다. 더 이상 발송되지 않습니다.",
    unInvalid: "이 수신 거부 링크는 유효하지 않습니다.",
    ceDone: "주소가 확인되었습니다. 이메일 알림이 이 주소로 발송됩니다.",
    ceInvalid: "이 확인 링크는 유효하지 않거나 만료되었습니다.",
    linkBusy: "요청이 너무 많습니다. 나중에 다시 시도해 주세요.",
  },
  "ru-RU": {
    dgGreeting: "Здравствуйте!",
    dgMore: "…и ещё {n}",
    dgViewPage: "Посмотрите на своей живой публичной странице:",
    dgUnsub: "Отписаться от этих писем:",
    ceSubject: "SigmaCV: подтвердите адрес для уведомлений",
    ceIntro: "Нажмите на ссылку ниже, чтобы подтвердить этот адрес для дайджестов синхронизации:",
    ceIgnore:
      "Если вы этого не запрашивали, просто проигнорируйте это письмо — ничего отправлено не будет.",
    dgSubject: "SigmaCV: найдены новые записи для вашего CV ({n})",
    dgIntro: "SigmaCV проверил открытые источники и нашёл новые записи для вашего CV.",
    dgAdded: "Добавлено в CV автоматически, ничего делать не нужно: {n}",
    dgReview: "Ждёт вашего решения: {n}",
    dgCta: "Откройте своё CV в редакторе:",
    dgCtaReview: "Примите решение в редакторе:",
    dgWhy:
      "Вы сами подписались на эти письма. Они приходят не чаще раза в месяц и только если найдено что-то новое.",
    unAsk: "Отключить почтовые уведомления? Больше писем не будет.",
    unButton: "Отключить уведомления",
    unDone: "Почтовые уведомления отключены. Больше писем не будет.",
    unInvalid: "Эта ссылка для отписки недействительна.",
    ceDone: "Ваш адрес подтверждён. Уведомления будут приходить на него.",
    ceInvalid: "Ссылка для подтверждения недействительна, или срок её действия истёк.",
    linkBusy: "Слишком много запросов. Попробуйте позже.",
  },
};

/** Digest-email strings for a locale (falls back to en-US). */
export function digestEmail(locale: string): DigestEmailStrings {
  return DIGEST_EMAIL[asLocale(locale)];
}
