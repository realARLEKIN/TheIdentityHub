import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import fr from "./locales/fr.json";
import en from "./locales/en.json";

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      fr: { translation: fr },
      en: { translation: en },
    },
    fallbackLng: "en",
    supportedLngs: ["fr", "en"],
    load: "languageOnly",
    detection: {
      // `navigator` volontairement absent : la langue par défaut est l'anglais
      // (`fallbackLng`), quelle que soit la langue du système. Seul un choix explicite
      // de l'utilisateur, mémorisé en localStorage, s'en écarte.
      order: ["localStorage"],
      caches: ["localStorage"],
      lookupLocalStorage: "identityhub-language",
    },
    interpolation: { escapeValue: false },
  });

export default i18n;
