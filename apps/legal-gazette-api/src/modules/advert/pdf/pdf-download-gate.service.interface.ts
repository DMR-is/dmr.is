export interface IPdfDownloadGate {
  /**
   * Runs the render behind a PDF download. Requests for the same publication
   * share one render, and the others wait for a slot. Answers 503 when the wait
   * queue is full too, without running `render`.
   *
   * A route that uses it must be in `ROUTES_WITHOUT_TRANSACTION`: a waiting
   * request would otherwise hold a database connection, and a shared render
   * would belong to the transaction of whichever request came first.
   */
  run(publicationId: string, render: () => Promise<Buffer>): Promise<Buffer>
}

export const IPdfDownloadGate = Symbol('IPdfDownloadGate')
