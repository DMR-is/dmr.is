/* eslint-disable no-console */
import { exec, execFile } from 'child_process'
import { randomUUID } from 'crypto'
import fs from 'fs'
import { mkdir, readFile, readlink, rm, writeFile } from 'fs/promises'
import os from 'os'
import path from 'path'

import { cleanTitle } from '@dmr.is/regulations-tools/cleanTitle'
import {
  ensureISODate,
  ensureRegName,
  isNonNull,
  nameToSlug,
  prettyName,
  slugToName,
  toISODate,
  toISODateTime,
} from '@dmr.is/regulations-tools/utils'

import {
  AWS_BUCKET_NAME,
  AWS_REGION_NAME,
  MEDIA_BUCKET_FOLDER,
  PDF_TEMPLATE_UPDATED,
} from '../constants'
import {
  Appendix,
  HTMLText,
  ISODateTime,
  RegName,
  RegQueryName,
  Regulation,
  RegulationDiff,
  RegulationMaybeDiff,
  RegulationRedirect,
} from '../routes/types'
import { cleanupInProcess } from '../utils/cleanup-process'
import { escapeHtml } from '../utils/escapeHtml'
import { createQueue, QueueFullError } from '../utils/job-queue'
import { formatDate as fmt } from '../utils/misc'
import { sanitizeRegulationHtml } from '../utils/sanitizeRegulationHtml'
import { fetchModifiedDate, getRegulation } from './Regulation'

import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import arrayToObject from '@hugsmidjan/qj/arrayToObject'
import { SECOND } from '@hugsmidjan/qj/time'

export type InputRegulation = Pick<
  Regulation,
  'title' | 'text' | 'appendixes' | 'comments'
> & {
  name?: Regulation['name']
  showingDiff?: undefined
  lastAmendDate?: undefined
  timelineDate?: undefined
  repealedDate?: undefined
  repealed?: undefined
  ministry?: string
  publishedDate?: Regulation['publishedDate']
  // signatureDate?: Regulation['signatureDate'];
  // effectiveDate?: Regulation['effectiveDate'];
  history?: undefined
  pdfVersion?: undefined
}

// ---------------------------------------------------------------------------

const fylgiskjalClass = (txt: string) => {
  const hasFylgiskjal = /^Fylgiskjal(\s|$)/i.test(txt)
  let fylgiskjalClass = ''

  if (hasFylgiskjal) {
    fylgiskjalClass = ' fylgiskjal__title'
  }
  return fylgiskjalClass
}

// ---------------------------------------------------------------------------

const getStatusText = (regulation: RegulationMaybeDiff): string => {
  const {
    timelineDate,
    lastAmendDate,
    publishedDate,
    history,
    showingDiff,
    repealed,
    repealedDate,
  } = regulation
  const today = toISODate(new Date())
  const printoutDateStr =
    ' <small class="printoutdate">(Dags. skjals ' + fmt(today) + ')</small>'

  if (showingDiff) {
    const { from: dateFrom, to: dateTo } = showingDiff

    const affectingRegulations = Object.values(
      arrayToObject(
        history.filter(
          ({ effect, date }) =>
            effect === 'amend' && dateFrom <= date && date <= dateTo,
        ),
        'name',
      ),
    )
    const affectingNames = affectingRegulations
      .map((affectingReg, i, arr) => {
        const separator = i === 0 ? '' : i < arr.length - 1 ? ', ' : ' og '
        return separator + prettyName(affectingReg.name)
      })
      .join('')

    const isFuture = today < dateTo

    return (
      'Sýnir breytingar ' +
      (isFuture ? 'væntanlegar' : 'gerðar') +
      (affectingRegulations.length === 1
        ? ` þann ${fmt(dateTo)}`
        : ` á tímabilinu ${fmt(dateFrom)} til ${fmt(dateTo)}`) +
      `\n<small class="affecting">af rg.nr. ${affectingNames}</small>` +
      ' ' +
      printoutDateStr +
      (isFuture ? ' ' + printoutDateStr : '')
    )
  }

  if (!timelineDate || timelineDate === (lastAmendDate || publishedDate)) {
    // Nýjasta gildandi útgáfa
    const fmtLastModified = fmt(lastAmendDate || publishedDate)

    if (repealed) {
      return (
        `Útgáfa sem gilti frá ${fmtLastModified} fram að ` +
        (repealedDate ? ` brottfellingu ${fmt(repealedDate)}` : 'ógildingu')
      )
    }
    return `Útgáfa í gildi frá ${fmtLastModified}` + printoutDateStr
  }

  // non-current version
  const nextTimelineDate = (() => {
    const idx = [{ date: publishedDate }]
      .concat(history)
      .findIndex((item) => item.date === timelineDate)
    const nextItem = idx > -1 && history[idx]
    return nextItem ? nextItem.date : undefined
  })()
  const fmtDateFrom = fmt(timelineDate)
  const fmtDateTo = fmt(nextTimelineDate || today)

  // framtíðar útgáfur
  if (today < timelineDate) {
    if (nextTimelineDate) {
      return (
        `Væntanleg útgáfa sem á að gilda frá ${fmtDateFrom} til ${fmtDateTo}` +
        printoutDateStr
      )
    }
    return (
      `Væntanleg útgáfa sem á að taka gildi ${fmtDateFrom}` + printoutDateStr
    )
  }

  // NOTE: við gerum engan sérstakan greinarmun á upprunalegri
  // útgáfu og öðrum eldri útgáfum
  return `Útgáfa sem gilti á tímabilinu ${fmtDateFrom} til ${fmtDateTo}`
}

// ---------------------------------------------------------------------------
// esbuild flattens the bundle, so in production the stylesheet ends up right
// next to this module. Loaded unbundled (tests, scripts) it is still at its
// source location in `src/`, one directory up. Try both rather than making
// this module impossible to import outside the bundle — but still fail loudly
// if the stylesheet is genuinely missing, since a PDF without it is broken.
const cssCandidates = [
  path.join(__dirname, 'RegulationPdf.css'),
  path.join(__dirname, '..', 'RegulationPdf.css'),
]
const cssPath = cssCandidates.find((candidate) => fs.existsSync(candidate))
if (!cssPath) {
  throw new Error(
    'RegulationPdf.css not found. Looked in: ' + cssCandidates.join(', '),
  )
}
const CSS = fs.readFileSync(cssPath, 'utf8')

/**
 * What the page may load. Scripts stay allowed, because pagedjs-cli lays the
 * pages out with its own.
 */
const CONTENT_SECURITY_POLICY = [
  "frame-src 'none'",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  'img-src https: data:',
].join('; ')

const pdfTmplate = (
  regulation: RegulationMaybeDiff | InputRegulation,
  draft?: boolean,
) => {
  const { name, appendixes, comments = '', publishedDate } = regulation

  // The titles in a diff are HTML, with the changes marked. Others are text.
  const titleToHtml = (title: string) =>
    regulation.showingDiff
      ? sanitizeRegulationHtml(title as HTMLText)
      : escapeHtml(title)

  const title = titleToHtml(regulation.title)
  const pdfVersion = escapeHtml(regulation.pdfVersion ?? '')
  const nameStr = name && prettyName(name)

  let statusText: string | undefined

  if (!draft) {
    if (!regulation.history) {
      statusText = publishedDate && `${fmt(publishedDate)}`
    } else {
      statusText = getStatusText(regulation)
    }
  }

  const footerStr = pdfVersion
    ? `<a class="pdfurl" href="${pdfVersion}">${pdfVersion}</a>`
    : ''

  // Only drafts are signed, and their ministry is a name.
  const ministrySignature =
    draft && typeof regulation.ministry === 'string' && regulation.ministry
      ? `<section class="signature"><p>${escapeHtml(regulation.ministry)},<pre>                          </pre></p></section>`
      : ''

  const titleSub = title.replace(/^Reglugerð /, '')

  return `
<html>
  <head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
    <title>${title}</title>
    <style>${CSS}</style>
  </head>
  <body>
    <div class="regulation__meta">
      ${
        name
          ? `<div class="regulation__name">Nr. <strong>${nameStr}</strong></div>`
          : ''
      }
      ${statusText ? `<div class="regulation__status">${statusText}</div>` : ''}
      ${footerStr ? `<div class="regulation__footer">${footerStr}</div>` : ''}
      </div>
    <div class="regulation__prefix">REGLUGERÐ</div>
    <h1 class="regulation__title">${titleSub}</h1>

    <div class="regulation__text">
      ${sanitizeRegulationHtml(regulation.text)}
      ${ministrySignature}
    </div>

    ${appendixes.length ? '<div class="appendixes">' : ''}
    ${appendixes
      .map(
        ({ title, text }) => `
    <section class="appendix">
      <h2 class="appendix__title${fylgiskjalClass(title)}">${titleToHtml(title)}</h2>
      <div class="appendix__text">
        ${sanitizeRegulationHtml(text)}
      </div>
    </section>
    `,
      )
      .join('')}

    ${appendixes.length ? '</div>' : ''}

    ${
      comments &&
      `
    <section class="comments">
      <h2 class="comments__title">Athugasemdir ritstjóra</h2>
      ${sanitizeRegulationHtml(comments)}
    </section>
    `
    }

    ${
      draft
        ? ''
        : `<section class="disclaimer">
      <h2 class="disclaimer__title">Fyrirvari</h2>
      <div class="disclaimer__text">
        <p>Reglugerðir eru birtar í B-deild Stjórnartíðinda skv. 3. gr. laga um Stjórnartíðindi og Lögbirtingablað, nr. 15/2005, sbr. reglugerð um útgáfu Stjórnartíðinda nr. 958/2005.</p>
        <p>Sé misræmi milli þess texta sem birtist hér í safninu og þess sem birtur er í útgáfu B-deildar Stjórnartíðinda skal sá síðarnefndi ráða.</p>
      </div>
    </section>`
    }

  </body>
</html>`
}

// ===========================================================================

// All transient PDF artifacts (HTML input, PDF output, and the per-render
// Chromium user-data dir) live under a single dedicated directory so they can
// be reliably cleaned up — both per render and via a startup sweep.
const PDF_TMP_DIR = path.join(os.tmpdir(), 'regulations-pdf')

try {
  fs.mkdirSync(PDF_TMP_DIR, { recursive: true })
} catch (err) {
  console.error('Unable to create PDF temp dir', err)
}

/**
 * Removes any leftover PDF temp artifacts (e.g. Chromium profile dirs orphaned
 * by timed-out/OOM-killed renders, or temp files from a previous process that
 * crashed). Safe to call on startup; recreates an empty temp dir afterwards.
 */
export const cleanupPdfTempDir = async () => {
  try {
    await rm(PDF_TMP_DIR, { recursive: true, force: true })
    await mkdir(PDF_TMP_DIR, { recursive: true })
  } catch (err) {
    console.error('Unable to clean PDF temp dir', err)
  }
}

/**
 * Logs the versions of the PDF render toolchain once, at startup.
 *
 * Neither Chromium (`apk add chromium`) nor pagedjs-cli (`npm install -g`) is
 * version-pinned in the Dockerfile, so an image rebuild can silently swap the
 * renderer with no code change — which is exactly how PDF rendering broke in
 * July 2026 (Chromium 149 -> 150 between two releases). Recording the versions
 * makes that drift visible in the logs instead of invisible.
 */
export const logRenderToolchain = () => {
  const version = (label: string, cmd: string) =>
    exec(cmd, (err, stdout) => {
      console.info(
        `PDF renderer ${label}:`,
        err
          ? `UNAVAILABLE (${err.message.split('\n')[0]})`
          : // `npm ls` prints a small tree; the package is on the last line.
            stdout.trim().split('\n').pop()?.replace(/^\W+/, ''),
      )
    })

  // pagedjs-cli has no --version flag, so ask npm for the installed version.
  version('chromium', `${process.env.PUPPETEER_EXECUTABLE_PATH} --version`)
  version('pagedjs-cli', 'npm ls -g --depth=0 pagedjs-cli')
}

/** pagedjs-cli's own limit, which it applies to each of its steps. */
const RENDER_STEP_LIMIT = 90 * SECOND
/** The limit on a whole render. Afterwards its processes are killed. */
const RENDER_DEADLINE = RENDER_STEP_LIMIT + 10 * SECOND

/** Every render starts its own Chromium, so drafts and published PDFs share this. */
const renderQueue = createQueue({ running: 2, waiting: 10 })

const runPagedjs = (htmlFile: string, outFile: string, userDataDir: string) =>
  new Promise<void>((resolve, reject) => {
    execFile(
      'pagedjs-cli',
      [
        htmlFile,
        '--browserArgs',
        `--no-sandbox,--font-render-hinting=none,--user-data-dir=${userDataDir}`,
        '--timeout',
        String(RENDER_STEP_LIMIT),
        '--output',
        outFile,
      ],
      {
        // pagedjs-cli reports render progress and Chromium reports crashes on
        // stdout/stderr. `execFile` buffers both and drops them unless the
        // callback asks for them — without this a failed render logs only the
        // command line, which is what made the July 2026 outage undiagnosable.
        // 1MB (the default) is not enough for a chatty render, and overflowing
        // it would itself fail the render.
        maxBuffer: 10 * 1024 * 1024,
        timeout: RENDER_DEADLINE,
        killSignal: 'SIGKILL',
      },
      (err, stdout, stderr) => {
        if (err) {
          console.error('pagedjs-cli failed', {
            // `signal` distinguishes a Chromium/Node abort (SIGABRT) from
            // a kernel OOM kill (SIGKILL) from a clean non-zero exit.
            // `killed` is true when the deadline ended the render.
            code: err.code,
            signal: err.signal,
            killed: err.killed,
            stdout,
            stderr,
          })
          reject(err)
        } else {
          resolve()
        }
      },
    )
  })

/**
 * Kills the Chromium that uses a profile, if it is still running.
 *
 * Puppeteer starts Chromium in a process group of its own, so it outlives a
 * pagedjs-cli that was killed. The lock in the profile is a link to
 * `<hostname>-<pid>`, and that pid is also the id of the group.
 */
const killChromium = async (userDataDir: string) => {
  try {
    const lock = await readlink(path.join(userDataDir, 'SingletonLock'))
    const pid = Number(lock.split('-').pop())
    // 0 and 1 would reach processes outside the group.
    if (pid > 1) {
      process.kill(-pid, 'SIGKILL')
    }
  } catch (err) {
    // There is no lock, or Chromium has already ended.
    const { code } = err as NodeJS.ErrnoException
    if (code !== 'ENOENT' && code !== 'ESRCH') {
      console.error('Unable to end Chromium', err)
    }
  }
}

const renderPdf = async (html: string): Promise<Buffer> => {
  const outFile = path.join(PDF_TMP_DIR, randomUUID())
  const htmlFile = outFile + '.html'
  // Give Chromium a user-data dir we own, so we can delete it ourselves.
  // Puppeteer only auto-cleans a profile dir it created itself, so on a
  // timed-out or OOM-killed render the default dir leaks. Owning it lets us
  // guarantee cleanup below.
  const userDataDir = outFile + '-chrome'

  try {
    await writeFile(htmlFile, html)
    await runPagedjs(htmlFile, outFile, userDataDir)
    return await readFile(outFile)
  } finally {
    await killChromium(userDataDir)
    await Promise.all(
      [htmlFile, outFile, userDataDir].map((file) =>
        // A killed process may still be writing, which is what `maxRetries` is for.
        rm(file, { recursive: true, force: true, maxRetries: 3 }).catch(() => {
          /* best-effort cleanup. */
        }),
      ),
    )
  }
}

/** Rejects with a `QueueFullError` when too many renders are waiting. */
const makeRegulationPdf = async (
  regulation?:
    | InputRegulation
    | Regulation
    | RegulationDiff
    | RegulationRedirect,
  draft?: boolean,
): Promise<Buffer | false> => {
  if (!regulation || 'redirectUrl' in regulation) {
    return false
  }

  const html = pdfTmplate(regulation, draft)

  try {
    return await renderQueue(() => renderPdf(html))
  } catch (err) {
    if (err instanceof QueueFullError) {
      throw err
    }
    console.error('Unable to create PDF', err)
    return false
  }
}

// ---------------------------------------------------------------------------

const DRAFT_TEXT_FIELDS = [
  'name',
  'publishedDate',
  'title',
  'ministry',
  'text',
  'comments',
]

const hasOnlyPrimitives = (obj: object, fields: Array<string>) =>
  fields.every((field) => {
    const value = (obj as Record<string, unknown>)[field]
    return value == null || typeof value !== 'object'
  })

/**
 * Whether the text fields of a draft can be read as strings. A missing or empty
 * body passes, and is answered with a 404 further down.
 */
export const isDraftPdfBody = (body: unknown): boolean => {
  if (typeof body !== 'object' || body == null) {
    return true
  }
  const { appendixes } = body as Record<string, unknown>
  return (
    hasOnlyPrimitives(body, DRAFT_TEXT_FIELDS) &&
    (!Array.isArray(appendixes) ||
      appendixes.every(
        (appendix: unknown) =>
          typeof appendix !== 'object' ||
          appendix == null ||
          hasOnlyPrimitives(appendix, ['title', 'text']),
      ))
  )
}

const cleanUpRegulationBodyInput = async (
  reqBody: unknown,
): Promise<InputRegulation | undefined> => {
  if (typeof reqBody !== 'object' || reqBody == null) {
    return
  }
  const body = reqBody as Record<string, unknown>

  const name = ensureRegName(String(body.name))
  const publishedDate = ensureISODate(String(body.publishedDate))
  // const signatureDate = ensureISODate(String(body.signatureDate));
  // const effectiveDate = ensureISODate(String(body.effectiveDate));

  const dirtyTitle = String(body.title)
  const ministry = String(body.ministry ?? '')
  const dirtyText = String(body.text) as HTMLText
  const dirtyCommments = String(body.comments || '') as HTMLText
  const dirtyAppendixes = (
    Array.isArray(body.appendixes) ? body.appendixes : []
  )
    .map((wat: unknown): Appendix | undefined => {
      if (typeof wat !== 'object' || wat == null) {
        return
      }
      const appendix = wat as Record<string, unknown>
      return {
        title: cleanTitle(String(appendix.title)),
        text: String(appendix.text) as HTMLText,
      }
    })
    .filter(isNonNull)

  const title = cleanTitle(dirtyTitle)
  const { text, appendixes, comments } = (await cleanupInProcess({
    text: dirtyText,
    appendixes: dirtyAppendixes,
    comments: dirtyCommments,
  })) as Pick<Regulation, 'text' | 'appendixes' | 'comments'>

  if (title && text) {
    return {
      title,
      text,
      appendixes,
      comments,
      name,
      publishedDate,
      ministry,
      // signatureDate,
      // effectiveDate,
    }
  }
}

// ---------------------------------------------------------------------------

// Built lazily, matching getS3Client() in utils/file-upload.ts. v2 constructed
// happily with an unset region and only failed on use; v3 throws "Region is
// missing" from the constructor, which at module scope would take the whole
// process down at import time rather than at the first S3 call.
//
// Lazy is necessary but not sufficient: AWS_REGION_NAME falls back to '' when
// none of the three env vars is set (constants.ts, where the matching throw is
// deliberately commented out), and `new S3Client({ region: '' })` throws
// *synchronously*. Both callers below therefore construct inside their own
// try/catch, so a missing region degrades to "render without the cache" the way
// v2 did, instead of escaping past the handler and killing PDF generation.
let s3Client: S3Client | undefined

const getS3Client = () => {
  if (!s3Client) {
    s3Client = new S3Client({ region: AWS_REGION_NAME })
  }
  return s3Client
}

const doLog = !!MEDIA_BUCKET_FOLDER

/**
 * Reads a cached PDF from S3.
 *
 * This used to be an unauthenticated `fetch()` against the bucket's public
 * URL, which could never work: the bucket is private (it is a CloudFront
 * origin), so anonymous reads get a 403 even for objects that exist. Going
 * through the SDK signs the request with the task role, which already grants
 * `s3:GetObject` on this bucket.
 *
 * A miss is normal and expected — it just means the PDF has to be rendered —
 * so `NoSuchKey` stays quiet. Anything else means the cache is misconfigured
 * rather than merely cold, and is worth surfacing: the previous version
 * swallowed every error identically, which is why a completely dead cache went
 * unnoticed.
 */
const fetchPdf = async (fileKey: string) => {
  // getS3Client() is inside the try on purpose: it can throw synchronously, and
  // a `.catch()` chained onto the send() call would never see it.
  try {
    const res = await getS3Client().send(
      new GetObjectCommand({ Bucket: AWS_BUCKET_NAME, Key: fileKey }),
    )
    // v2 resolved `Body` to a Buffer; v3 resolves it to a stream. Typed as
    // the plain `Buffer` the rest of this file uses -- narrowing it here to
    // Buffer<ArrayBuffer> would just push a mismatch onto makeRegulationPdf.
    const contents: Buffer = Buffer.from(await res.Body!.transformToByteArray())
    return {
      contents,
      modifiedDate:
        toISODateTime(res.LastModified?.toISOString()) || ('' as const),
    } as const
  } catch (error: unknown) {
    // v2 reported this as `code`, v3 reports it as `name`. Reading the wrong
    // one would turn every ordinary cache miss into an error log.
    const code = (error as { name?: string })?.name
    if (code !== 'NoSuchKey' && code !== 'NotFound') {
      console.error('Unable to read cached PDF', fileKey, code ?? error)
    }
    return { contents: false, modifiedDate: '' } as const
  }
}

const uploadPdf = async (fileKey: string, pdfContents: Buffer) => {
  // Caching is best-effort: this must never reject, or a failure here would
  // discard an already-rendered PDF. getS3Client() is inside the try for the
  // same reason as in fetchPdf -- it can throw synchronously.
  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: AWS_BUCKET_NAME,
        Key: fileKey,
        ContentType: 'application/pdf',
        Body: pdfContents,
      }),
    )
    // v2's upload() echoed the key back; PutObjectCommand does not, and
    // fileKey is what it was given anyway.
    doLog && console.info('🆗 Uploaded', fileKey)
  } catch (error: unknown) {
    // Upload failures used to log at `console.info`, so an S3 client built
    // with an empty region failed silently for months.
    const message = error instanceof Error ? error.message : error
    console.error('Unable to cache PDF', fileKey, message)
  }
}

type RegOpts = {
  name: RegQueryName
  date?: Date | 'current'
  diff?: boolean
  earlierDate?: Date | 'original'
}

const getPrettyPdfFilename = (
  opts: RegOpts,
  name: RegName,
  lastModified: ISODateTime,
) => {
  const { date, diff, earlierDate } = opts

  const nameTxt = nameToSlug(name)
  const dateTxt = toISODate(date ? date : lastModified)
  const diffTxt = diff ? ' breytingar' : ''
  const earlierDateTxt = !earlierDate
    ? ''
    : earlierDate === 'original'
      ? ' frá upphafi'
      : ` síðan ${toISODate(earlierDate)}`

  return `Reglugerð ${nameTxt} (${dateTxt + diffTxt + earlierDateTxt})`
}

const _keyPrefix = MEDIA_BUCKET_FOLDER ? MEDIA_BUCKET_FOLDER + '/' : ''

const getPdfFileKey = (routePath: string) =>
  `${_keyPrefix}pdf/${routePath.replace(/\//g, '--')}.pdf`

function getDraftPdfFilename(draftRegulation: InputRegulation): string {
  const parts = [
    'Reglugerð í vinnslu ',
    toISODate(new Date()),
    draftRegulation.name ? ` - ${draftRegulation.name}` : null,
    '.pdf',
  ].filter((n?: string | null): n is string => Boolean(n))

  return parts.join('')
}

// ===========================================================================

type PDFGenResults = {
  fileName?: string
  pdfContents?: Buffer | false
  error?: string
}

export const makeDraftPdf = async (body: unknown): Promise<PDFGenResults> => {
  const unpublishedReg = await cleanUpRegulationBodyInput(body)
  if (unpublishedReg) {
    const fileName = getDraftPdfFilename(unpublishedReg)
    const pdfContents = await makeRegulationPdf(unpublishedReg, true)
    return { fileName, pdfContents }
  }
  return {}
}

// ===========================================================================

const _makePublishedPdf = async (
  routePath: string,
  opts: RegOpts,
): Promise<PDFGenResults> => {
  const { date, name, diff, earlierDate } = opts

  const regName = slugToName(name)
  const fileKey = getPdfFileKey(routePath)

  try {
    const [pdf, regModified] = await Promise.all([
      fetchPdf(fileKey),
      fetchModifiedDate(regName, date),
    ])

    const regulationExists = !!regModified

    if (regulationExists) {
      let pdfContents = pdf.contents

      // NOTE: regModified is really an ISODate with a faux timestamp appended,
      // because regulations/regulationchanges don't have a modified timestamp.
      // This may cause some weird behavior sometimes.

      const doGeneratePdf =
        !pdfContents ||
        pdf.modifiedDate < regModified ||
        pdf.modifiedDate < PDF_TEMPLATE_UPDATED

      if (doGeneratePdf) {
        const { regulation, error } = await getRegulation(
          regName,
          { date, diff, earlierDate },
          routePath,
        )

        if (error != null) {
          return { error }
        }

        pdfContents = await makeRegulationPdf(regulation)
        pdfContents && uploadPdf(fileKey, pdfContents)
      }
      const fileName = getPrettyPdfFilename(opts, regName, regModified)
      return { fileName, pdfContents }
    }
  } catch (error) {
    if (error instanceof QueueFullError) {
      throw error
    }
    console.info(error)
  }

  return {}
}

// ---------------------------------------------------------------------------

const pdfJobs: Record<
  string,
  ReturnType<typeof _makePublishedPdf> | undefined
> = {}

export const makePublishedPdf = (routePath: string, opts: RegOpts) => {
  let job = pdfJobs[routePath]

  if (!job) {
    job = _makePublishedPdf(routePath, opts)
    pdfJobs[routePath] = job
    const clearJob = () => {
      delete pdfJobs[routePath]
    }
    job.then(clearJob, clearJob)
  }
  return job
}
