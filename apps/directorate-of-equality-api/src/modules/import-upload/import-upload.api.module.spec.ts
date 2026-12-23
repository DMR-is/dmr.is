const BUCKET_VARIABLE = 'AWS_SALARY_ANALYSIS_FILES_BUCKET'

/** The module decides at load, so each case loads it afresh. */
const registeredControllers = (bucket?: string): Array<string> => {
  if (bucket === undefined) {
    delete process.env[BUCKET_VARIABLE]
  } else {
    process.env[BUCKET_VARIABLE] = bucket
  }

  let names: Array<string> = []
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { ImportUploadApiModule } = require('./import-upload.api.module')
    names = Reflect.getMetadata('controllers', ImportUploadApiModule).map(
      (controller: { name: string }) => controller.name,
    )
  })

  return names
}

describe('ImportUploadApiModule', () => {
  const originalBucket = process.env[BUCKET_VARIABLE]

  afterAll(() => {
    if (originalBucket === undefined) {
      delete process.env[BUCKET_VARIABLE]
    } else {
      process.env[BUCKET_VARIABLE] = originalBucket
    }
  })

  it('registers the local upload route when no bucket is configured', () => {
    expect(registeredControllers()).toEqual([
      'ImportUploadController',
      'ImportUploadLocalController',
    ])
  })

  it('leaves the local upload route out when a bucket is configured', () => {
    expect(registeredControllers('some-bucket')).toEqual([
      'ImportUploadController',
    ])
  })
})
