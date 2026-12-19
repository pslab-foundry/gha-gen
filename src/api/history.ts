/** A job of a past workflow run, as the GitHub REST API reports it. */
export interface HistoricJob {
    readonly name: string;
    readonly conclusion: string | null;
    readonly started_at: string;
    readonly completed_at: string | null;
}
