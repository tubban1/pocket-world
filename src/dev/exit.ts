/** embedded-postgres stops its servers when Node is about to leave, and then leaves with code 0, whatever went wrong before.
 *  Import this first: a run that failed says so to the shell and to CI. */
process.prependListener('beforeExit', () => { if (process.exitCode) process.exit(process.exitCode); });
