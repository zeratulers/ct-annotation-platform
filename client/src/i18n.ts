import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zh from './locales/zh.json';
import en from './locales/en.json';

const saved = localStorage.getItem('lang') || (navigator.language.startsWith('zh') ? 'zh' : 'en');

i18n.use(initReactI18next).init({
  resources: { zh: { translation: zh }, en: { translation: en } },
  lng: saved,
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export function setLang(lng: string) {
  localStorage.setItem('lang', lng);
  i18n.changeLanguage(lng);
}

export default i18n;
