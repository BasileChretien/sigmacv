import { describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { privacyStrings } from "@/lib/i18n/privacy";

describe("privacyStrings", () => {
  it("localizes the privacy notice and falls back to English", () => {
    expect(privacyStrings("en-US").heading).toBe("Privacy & Data Protection");
    expect(privacyStrings("fr-FR").heading).toBe("Confidentialité et protection des données");
    expect(privacyStrings("ja-JP").metaTitle).toBe("プライバシー");
    expect(privacyStrings("xx-XX").heading).toBe(privacyStrings("en-US").heading);
  });

  it("has every field non-empty for all 10 locales", () => {
    for (const loc of SUPPORTED_LOCALES) {
      for (const value of Object.values(privacyStrings(loc))) {
        expect(value.length).toBeGreaterThan(0);
      }
    }
  });

  it("preserves brand/legal proper nouns in every locale", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const s = privacyStrings(loc);
      // Identity/legal anchors must survive translation.
      expect(s.controller).toContain("Basile Chrétien");
      expect(s.intro).toContain("GDPR");
      expect(s.intro).toContain("APPI");
      expect(s.data).toContain("OpenAlex");
      // The data list must name the registries queried by NAME + organisation.
      expect(s.data).toContain("ClinicalTrials.gov");
      expect(s.data).toContain("NIH RePORTER");
      // The preview paragraph: Art. 14(5)(b) (notice in lieu of individual
      // information), the legitimate-interest basis, and the objection address.
      expect(s.preview).toContain("Art. 14(5)(b)");
      expect(s.preview).toContain("Art. 6(1)(f)");
      expect(s.preview).toContain("privacy@sigmacv.org");
      // The lookup is disclosed where the preview is.
      expect(s.preview).toContain("/search");
      // The lookup's cache is disclosed as memory-only and short-lived, never as "nothing".
      expect(s.preview).not.toMatch(
        /stores nothing|no almacena nada|ne conserve rien|speichert nichts/,
      );
      // Non-users: the Art. 21 objection route with a 30-day promise.
      expect(s.nonUserRights).toContain("Art. 21");
      expect(s.nonUserRights).toContain("privacy@sigmacv.org");
      expect(s.nonUserRights).toContain("30");
      // The self-service route is named in every locale.
      expect(s.nonUserRights).toContain("/object");
      // The opt-in research clause must cite the consent legal basis.
      expect(s.research).toContain("Art. 6(1)(a)");
      // The AI-drafting disclosure must name the EU processor in every locale.
      expect(s.ai).toContain("Mistral AI");
      // The recipients paragraph must name OAI-PMH harvesters (repositories,
      // CRIS systems, aggregators) as recipients of an indexable page's
      // metadata, and the ROR affiliation listing as a separate opt-in —
      // appended AFTER the DataCite sentence it must not rewrite.
      expect(s.sharing).toContain("OAI-PMH");
      expect(s.sharing).toContain("CRIS");
      expect(s.sharing).toContain("ROR");
      expect(s.sharing.indexOf("DataCite")).toBeLessThan(s.sharing.indexOf("OAI-PMH"));
      // The institution page (/i/<ROR id>) is a further, separate opt-in —
      // appended AFTER the OAI-PMH sentence, naming ORCID iD among what appears.
      expect(s.sharing).toContain("/i/<ROR id>");
      expect(s.sharing.indexOf("/i/<ROR id>")).toBeGreaterThan(s.sharing.indexOf("OAI-PMH"));
      expect(s.sharing.slice(s.sharing.indexOf("/i/<ROR id>"))).toContain("ORCID iD");
    }
  });
});

describe("the OAI-PMH deleted records in the retention notice", () => {
  // A harvest of an institution set names that set on each deleted record, so
  // the notice must say so, in every locale, and never claim "nothing else"
  // (review of #561).
  const NAMES_THE_SET: Record<string, string> = {
    "en-US": "in a harvest of an institution set it has left, that set",
    "zh-CN": "回应该集合",
    "es-ES": "ese conjunto",
    "fr-FR": "cet ensemble",
    "de-DE": "diesem Set",
    "ja-JP": "そのセットも返します",
    "pt-BR": "esse conjunto",
    "it-IT": "quel set",
    "ko-KR": "그 세트도",
    "ru-RU": "этим набором",
  };

  it("states the 30 days, and that a set harvest names the set, in every locale", () => {
    for (const [loc, phrase] of Object.entries(NAMES_THE_SET)) {
      const retention = privacyStrings(loc).retention;
      expect(retention, loc).toContain("OAI-PMH");
      expect(retention, loc).toMatch(/30/);
      expect(retention, loc).toContain(phrase);
    }
    expect(privacyStrings("en-US").retention).not.toContain("nothing else");
  });
});

describe("the research paragraph names study 2026-0310", () => {
  // The panel's own label in each locale (`entry` in src/lib/i18n/researchPanel.ts,
  // #570): the notice sends people there, so it must use the same name.
  const PANEL: Record<string, string> = {
    "en-US": "Research participation",
    "zh-CN": "参与研究",
    "es-ES": "Participación en investigación",
    "fr-FR": "Participation à la recherche",
    "de-DE": "Forschungsteilnahme",
    "ja-JP": "研究への参加",
    "pt-BR": "Participação em pesquisa",
    "it-IT": "Partecipazione alla ricerca",
    "ko-KR": "연구 참여",
    "ru-RU": "Участие в исследовании",
  };

  it("names the institution, the approval and the panel in every locale", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const research = privacyStrings(loc).research;
      expect(research, loc).toContain("2026-0310");
      expect(research, loc).toMatch(/Nagoya|名古屋/);
      expect(research, loc).toContain(PANEL[loc]);
      expect(research, loc).toContain("ORCID iD");
    }
  });

  // The first sentence's subject is SigmaCV, so a bare pronoun opening the
  // second ("Lo llevan a cabo…", "Его проводят…") reads as Nagoya running SigmaCV.
  const STUDY_OPENER: Record<string, string> = {
    "en-US": "The study is run",
    "zh-CN": "该研究由",
    "es-ES": "El estudio lo llevan",
    "fr-FR": "L'étude est menée",
    "de-DE": "Die Studie wird",
    "ja-JP": "この研究は",
    "pt-BR": "O estudo é conduzido",
    "it-IT": "Lo studio è condotto",
    "ko-KR": "이 연구는",
    "ru-RU": "Исследование проводят",
  };

  it("opens the sentence on who runs the study with the study, not a pronoun", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const research = privacyStrings(loc).research;
      const second = research.slice(research.search(/[.。]/) + 1).trimStart();
      const opener = STUDY_OPENER[loc];
      expect(second.slice(0, opener?.length), loc).toBe(opener);
    }
  });

  it("says who answers for the research data, and that the study team receives it", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const { controller, sharing } = privacyStrings(loc);
      // The controller paragraph keeps Basile for the service and names the
      // study's research director for the research data.
      expect(controller, loc).toContain("Basile Chrétien");
      expect(controller, loc).toMatch(/Nagoya University|名古屋大学/);
      expect(controller, loc).toContain("Branko");
      expect(controller, loc).toContain("Aleksic");
      // The study team is the last recipient named.
      const tail = sharing.slice(sharing.indexOf("/i/<ror>/reconciliation"));
      expect(tail, loc).toMatch(/Nagoya University|名古屋大学/);
    }
  });

  // Accents are folded first, so "anônimo" (pt-BR) and "anónimo" (es, pt-PT)
  // match "anonim"; NFC then recomposes the Hangul that NFD splits into jamo.
  const callsAnonymous = (text: string): boolean =>
    /anonym|anonim|аноним|匿名|익명/i.test(
      text.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC"),
    );

  it("the anonymity guard catches the word in each script and spelling", () => {
    for (const word of [
      "anonymous data",
      "datos anónimos",
      "dados anônimos",
      "dados anónimos",
      "dati anonimi",
      "anonymisierte Daten",
      "анонимные данные",
      "匿名化",
      "익명",
    ]) {
      expect(callsAnonymous(word), word).toBe(true);
    }
  });

  it("never calls the research data anonymous: the approved sheet says it is pseudonymised", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const { research, controller, sharing } = privacyStrings(loc);
      for (const [key, text] of Object.entries({ research, controller, sharing })) {
        expect(callsAnonymous(text), `${loc} ${key}`).toBe(false);
      }
    }
  });
});

describe("the updates SigmaCV makes while the owner is away", () => {
  // A published CV is re-synced about daily whatever the email setting; an
  // unpublished one about weekly, only with the email updates on. The notice
  // must give both, and say when the list behind the emails is erased.
  const SAYS: Record<string, readonly string[]> = {
    "en-US": ["once a day", "once a week", "not published", "erased when you turn them off"],
    "zh-CN": ["每天一次", "每周一次", "未发布", "该列表即被清除"],
    "es-ES": [
      "una vez al día",
      "una vez por semana",
      "no está publicado",
      "se borra cuando los desactiva",
    ],
    "fr-FR": [
      "une fois par jour",
      "une fois par semaine",
      "n'est pas publié",
      "effacée lorsque vous les désactivez",
    ],
    "de-DE": [
      "einmal am Tag",
      "einmal pro Woche",
      "nicht veröffentlicht",
      "gelöscht, wenn Sie die E-Mail-Updates",
    ],
    "ja-JP": ["1 日 1 回", "週 1 回", "未公開", "オフにされた時点で消去"],
    "pt-BR": [
      "uma vez por dia",
      "uma vez por semana",
      "não está publicado",
      "apagada quando você os desativa",
    ],
    "it-IT": [
      "una volta al giorno",
      "una volta alla settimana",
      "non è pubblicato",
      "cancellato quando li disattivi",
    ],
    "ko-KR": ["하루에 한 번", "일주일에 한 번", "게시되지 않은", "알림을 끄면 삭제"],
    "ru-RU": ["раз в день", "раз в неделю", "не опубликовано", "удаляется, когда вы их отключаете"],
  };

  it.each([...SUPPORTED_LOCALES])("are disclosed in %s", (loc) => {
    const { purpose } = privacyStrings(loc);
    for (const phrase of SAYS[loc] ?? ["missing from SAYS"]) expect(purpose).toContain(phrase);
  });

  // Those updates query the public sources too, so the recipients paragraph
  // must not say it happens only when the owner signs in or syncs.
  const AUTOMATIC: Record<string, string> = {
    "en-US": "by you or automatically",
    "zh-CN": "自动进行",
    "es-ES": "por usted o automáticamente",
    "fr-FR": "lancée par vous ou automatique",
    "de-DE": "durch Sie oder automatisch",
    "ja-JP": "自動のもの",
    "pt-BR": "por você ou automaticamente",
    "it-IT": "da te o automaticamente",
    "ko-KR": "자동으로 실행",
    "ru-RU": "запущенной вами или автоматической",
  };

  it.each([...SUPPORTED_LOCALES])("are named among the queries to the sources in %s", (loc) => {
    const { sharing } = privacyStrings(loc);
    const beforeSources = sharing.slice(0, sharing.indexOf("OpenAlex"));
    expect(beforeSources).toContain(AUTOMATIC[loc] ?? "missing from AUTOMATIC");
  });
});

describe("letting other websites show a section", () => {
  it("is disclosed in every locale: the visitors' IP address, its basis and how long it is kept", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const { sharing } = privacyStrings(loc);
      const start = sharing.indexOf("/i/<ror>/reconciliation");
      const embed = sharing.slice(start, sharing.search(/Nagoya University|名古屋大学/));
      expect(embed, loc).toMatch(/\bIP\b|IP-/);
      expect(embed, loc).toContain("Art. 6(1)(f)");
      expect(embed, loc).toContain("14");
      expect(embed, loc).toMatch(/cookie|쿠키/i);
    }
    expect(privacyStrings("en-US").sharing).toContain("off by default, and separate from");
  });
});

describe("visitors' IP addresses", () => {
  it("are disclosed in every locale, with the basis and how long the counters are kept", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const { security } = privacyStrings(loc);
      expect(security, loc).toMatch(/\bIP\b/);
      expect(security, loc).toContain("Art. 6(1)(f)");
      expect(security, loc).toMatch(/14/);
    }
    // The public pages count by address for signed-in visitors too.
    expect(privacyStrings("en-US").security).toContain("whether or not you are signed in");
    expect(privacyStrings("en-US").security).toContain("within a few hours");
  });
});
