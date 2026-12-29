/** One still per case for the library and the briefing, rendered by the simulator itself. */
const FILES = import.meta.glob<string>('./pictures/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

export const pictureOf = (id: string): string | undefined => FILES[`./pictures/${id}.webp`];
