/**
 * Default names for the objects the engine creates (#198): New Node, Text Note, a new mind map's
 * Main Topic, and so on. The engine does not know the interface language (ADR-0009); the
 * interface provides the names for the current language (src/i18n does it on load) and the
 * engine falls back to English. Read at the moment an object is created, so a language switch
 * applies to the next object.
 */

export interface DefaultLabels {
  newNode: string;
  newIdea: string;
  textNote: string;
  typeText: string;
  newFrame: string;
  containerFrame: string;
  containerGroup: string;
  image: string;
  untitled: string;
  untitledDiagram: string;
  mainTopic: string;
  topic: string;
  subtopic: string;
  floatingTopic: string;
  nestedDiagram: string;
  nestedMindMap: string;
  summary: string;
  childNode: string;
  siblingNode: string;
  centralTopic: string;
  mainIdea: (n: number) => string;
}

export const ENGLISH_DEFAULT_LABELS: DefaultLabels = {
  newNode: 'New Node',
  newIdea: 'New Idea',
  textNote: 'Text Note',
  typeText: 'Type text here...',
  newFrame: 'New Frame',
  containerFrame: 'Container Frame',
  containerGroup: 'Container Group',
  image: 'Image',
  untitled: 'Untitled',
  untitledDiagram: 'Untitled Diagram',
  mainTopic: 'Main Topic',
  topic: 'Topic',
  subtopic: 'Subtopic',
  floatingTopic: 'Floating Topic',
  nestedDiagram: 'Nested Diagram',
  nestedMindMap: 'Nested MindMap',
  summary: 'Summary',
  childNode: 'Child Node',
  siblingNode: 'Sibling Node',
  centralTopic: 'Central Topic',
  mainIdea: (n) => `Main Idea ${n}`,
};

let source: () => DefaultLabels = () => ENGLISH_DEFAULT_LABELS;

/** Returns a function that puts the previous provider back. */
export function provideDefaultLabels(get: () => DefaultLabels): () => void {
  const previous = source;
  source = get;
  return () => {
    source = previous;
  };
}

export function defaultLabels(): DefaultLabels {
  return source();
}
