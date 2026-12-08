// Local mod (features/multiplayer-options-credits-design): the project's own
// addresses, in one place, for the fan-project notice, the rights-holder
// dialog and the Credits screen.
//
// `github` and `contact` are the owner's to fill in. The public repository is
// fauux01/1942reforged (2026-12-08); there is no contact address yet. While one is null the button
// that would use it shows, disabled, with "not set up yet" on it, so a
// rights holder is never sent somewhere that does not answer.

export const PROJECT_LINKS = Object.freeze({
  /** This project's repository (issues are where takedown requests go). */
  github: 'https://github.com/fauux01/1942reforged',
  /** An email address for rights holders, without `mailto:`. */
  contact: null,
  /** The project's creator as Credits names them, or null for a placeholder. */
  owner: null,
  /** The project this one grew from (Credits, BUILT ON). */
  upstream: 'https://github.com/sila-skandia/bfstats',
});

/** Where a rights holder opens an issue, or null while there is no repository. */
export const issuesUrl = () => (PROJECT_LINKS.github ? `${PROJECT_LINKS.github.replace(/\/$/, '')}/issues/new` : null);
