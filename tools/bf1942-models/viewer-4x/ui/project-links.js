// Local mod (features/multiplayer-options-credits-design): the project's own
// addresses, in one place, for the fan-project notice, the rights-holder
// dialog and the Credits screen.
//
// The public repository is fauux01/1942reforged (2026-12-08). There is no
// contact email on purpose: the owner stays anonymous, and rights holders
// open a GitHub issue, so the rights dialog shows no email button.

export const PROJECT_LINKS = Object.freeze({
  /** This project's repository (issues are where takedown requests go). */
  github: 'https://github.com/fauux01/1942reforged',
  /** An email address for rights holders, without `mailto:`. */
  contact: null,
  /** The project's creator as Credits names them, or null for a placeholder. */
  owner: 'fauux01',
  /** The project this one grew from (Credits, BUILT ON). */
  upstream: 'https://github.com/sila-skandia/bfstats',
});

/** Where a rights holder opens an issue, or null while there is no repository. */
export const issuesUrl = () => (PROJECT_LINKS.github ? `${PROJECT_LINKS.github.replace(/\/$/, '')}/issues/new` : null);
