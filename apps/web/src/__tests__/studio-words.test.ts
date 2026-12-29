/**
 * What a studio calls its work (packages/shared/src/config/studio-words.ts): the one list of words,
 * the grammar around them in English and Hebrew, and how a saved choice is read.
 */
import { describe, expect, it } from 'vitest';
import {
  GENERAL_WORDS,
  WORDS,
  WORD_IDS,
  defaultWord,
  hasStudioWord,
  checkWordChoices,
  parseWordChoices,
  resolveStudioWords,
  studioWordsOf,
  withStudioWords,
  withStudioWordsIn,
  wordIdFor,
  type Word,
} from '@shared/config/studio-words';
import { WORD_GRAMMAR } from '@shared/i18n/studio-word-grammar';
import { SUPPORTED_LANGUAGES } from '@shared/i18n/languages';

const project = (word: keyof typeof WORDS) => resolveStudioWords({ project: { word } }, 'generic');
const filming: Word = { en: { one: 'filming day', many: 'filming days' }, he: { one: 'יום צילום', many: 'ימי צילום', gender: 'm' } };

describe('the list of words', () => {
  it('has every word in every language, one and many', () => {
    for (const id of WORD_IDS) {
      for (const language of SUPPORTED_LANGUAGES) {
        expect(WORDS[id][language].one, `${id} ${language}`).toBeTruthy();
        expect(WORDS[id][language].many, `${id} ${language}`).toBeTruthy();
        expect(Boolean(WORDS[id][language].gender), `${id} ${language}`).toBe(WORD_GRAMMAR[language].gendered);
      }
    }
  });
});

describe('what a studio reads until it chooses', () => {
  it('a photographer: shoots; everyone else: projects; times booked online: appointments', () => {
    expect(defaultWord('project', 'photographer')).toBe('shoots');
    for (const skin of ['generic', 'dance-studio', 'beautician', 'private-tutor', null]) expect(defaultWord('project', skin)).toBe('projects');
    expect(defaultWord('appointment', 'photographer')).toBe('appointments');
  });
  it('photo wording only for a photographer studio, not for a studio that picked the word Shoots', () => {
    expect(resolveStudioWords({}, 'photographer').photography).toBe(true);
    expect(project('shoots').photography).toBe(false);
  });
  it('its own choice wins over the field', () => {
    const words = studioWordsOf({ skin: 'photographer', labels: { words: { project: { word: 'events' } } } });
    expect(words.project).toBe(WORDS.events);
    expect(words.appointment).toBe(WORDS.appointments);
    expect(words.photography).toBe(true);
  });
  it('knows which word from the list each way of working uses', () => {
    expect(wordIdFor({}, 'project', 'photographer')).toBe('shoots');
    expect(wordIdFor({ project: { word: 'jobs' } }, 'project', 'photographer')).toBe('jobs');
    expect(wordIdFor({ project: { own: filming } }, 'project', 'photographer')).toBeNull();
  });
});

describe('in English', () => {
  const say = (text: string, words = GENERAL_WORDS) => withStudioWords(text, words, 'en');
  it('one, many, capitals and a / an', () => {
    expect(say('%Projects%: %a_project% and 2 %projects%. %A_project%, the %project%.', project('jobs'))).toBe('Jobs: a job and 2 jobs. A job, the job.');
    expect(say('Add %a_project%. %A_project% is new.', project('events'))).toBe('Add an event. An event is new.');
    expect(say('Book %an_appointment%')).toBe('Book %an_appointment%');
    expect(say('Book %a_appointment%')).toBe('Book an appointment');
  });
  it('what a client reads: office words become a booking, the others stay', () => {
    for (const word of ['projects', 'jobs', 'cases'] as const) expect(say('Your %client_project%', project(word))).toBe('Your booking');
    expect(say('Your %client_project%', project('treatments'))).toBe('Your treatment');
    expect(say('Your %client_project%', resolveStudioWords({}, 'photographer'))).toBe('Your shoot');
    expect(say('Your %client_appointment%')).toBe('Your appointment');
  });
  it("a studio's own word", () => {
    const words = resolveStudioWords({ project: { own: filming } }, 'generic');
    expect(say('%Projects%: %a_project%, your %client_project%', words)).toBe('Filming days: a filming day, your filming day');
  });
  it('leaves other percent signs alone', () => {
    expect(say('50% off, 10%-20%, %name%')).toBe('50% off, 10%-20%, %name%');
  });
});

describe('in Hebrew', () => {
  const say = (text: string, words = GENERAL_WORDS) => withStudioWords(text, words, 'he');
  it('ה before the word, also on the last part of a pair', () => {
    expect(say('%the_project% ו%the_projects%', project('shoots'))).toBe('הצילום והצילומים');
    const words = resolveStudioWords({ project: { own: filming } }, 'generic');
    expect(say('%the_project%, תאריך ל%project_def%', words)).toBe('יום הצילום, תאריך ליום הצילום');
    expect(say('ל%project_def%', project('jobs'))).toBe('לעבודה');
  });
  it('the words around it agree', () => {
    expect(say('%project% %project:חדש|חדשה%', project('events'))).toBe('אירוע חדש');
    expect(say('%project% %project:חדש|חדשה%', project('jobs'))).toBe('עבודה חדשה');
    expect(say('%client_the_project% %client_project:בוטל|בוטלה%', project('projects'))).toBe('ההזמנה בוטלה');
    expect(say('%client_the_project% %client_project:בוטל|בוטלה%', project('shoots'))).toBe('הצילום בוטל');
  });
});

describe('a saved choice', () => {
  it('reads a word from the list and an own word', () => {
    expect(parseWordChoices({ words: { project: { word: 'jobs' }, appointment: { own: filming } } })).toEqual({
      project: { word: 'jobs' },
      appointment: { own: filming },
    });
  });
  it('anything unreadable counts as not chosen, and never breaks the other one', () => {
    const noGender = { ...filming, he: { one: 'א', many: 'ב' } };
    const noHebrew = { en: filming.en };
    for (const bad of ['jobs', { word: 'nope' }, { own: noGender }, { own: noHebrew }, { own: { ...filming, en: { one: ' ', many: 'x' } } }, null, 3]) {
      expect(parseWordChoices({ words: { project: bad, appointment: { word: 'visits' } } }), JSON.stringify(bad)).toEqual({ appointment: { word: 'visits' } });
    }
    for (const labels of [null, undefined, {}, { words: null }, 'x', []]) expect(parseWordChoices(labels)).toEqual({});
  });
  it('the set-up refuses a word that is not on the list', () => {
    expect(checkWordChoices({ project: { word: 'jobs' } })).toEqual({ project: { word: 'jobs' } });
    for (const bad of [{ project: { word: '<b>' } }, { project: { word: 'toString' } }, { project: null }, null, [], 'jobs']) expect(checkWordChoices(bad)).toBeNull();
  });
});

describe('a first guess at the other forms of an own word', () => {
  it.each([['party', 'parties'], ['day', 'days'], ['class', 'classes'], ['match', 'matches'], ['gig', 'gigs']])('%s → %s', (one, many) => {
    expect(WORD_GRAMMAR.en.guess(one)).toEqual({ one, many });
  });
  it.each([
    ['הופעה', 'הופעות', 'f'],
    ['תוכנית', 'תוכניות', 'f'],
    ['שיעור', 'שיעורים', 'm'],
    ['יום', 'יומים', 'm'],
  ])('%s → %s', (one, many, gender) => {
    expect(WORD_GRAMMAR.he.guess(one)).toEqual({ one, many, gender });
  });
});

it('fills every text inside an object, and says where a text has a place for the word', () => {
  expect(withStudioWordsIn({ a: ['%project%'], b: { c: '%Project%' }, n: 1 }, project('jobs'), 'en')).toEqual({ a: ['job'], b: { c: 'Job' }, n: 1 });
  expect(hasStudioWord('New %project%')).toBe(true);
  expect(hasStudioWord('50% of projects%')).toBe(false);
});
