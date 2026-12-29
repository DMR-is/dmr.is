export interface IApplicationPdfGate {
  /**
   * Runs the render of an application PDF, or waits for a place. Answers 503
   * when the wait queue is full too, without running `render`.
   *
   * The place is given back when `render` settles, so `render` must close its
   * page before it does.
   */
  run(render: () => Promise<Buffer>): Promise<Buffer>
}

export const IApplicationPdfGate = Symbol('IApplicationPdfGate')
