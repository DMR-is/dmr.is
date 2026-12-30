import { QueryTypes } from 'sequelize'

import { DB_LawChapter } from '../models'
import { LawChapter, LawChapterTree } from '../routes/types'
import { db } from '../utils/sequelize'

export async function getLawChapterTree(): Promise<LawChapterTree> {
  const chapters = await DB_LawChapter.findAll({ order: [['slug', 'ASC']] })

  const parents: {
    [key: string]: LawChapter & {
      subChapters: Array<LawChapter>
    }
  } = {}

  chapters.forEach((chapter) => {
    const { parentId, title, slug } = chapter
    const parentChapter = parentId && parents[parentId]
    if (parentChapter) {
      parentChapter.subChapters.push({
        name: title,
        slug,
      })
    } else {
      parents[chapter.id] = {
        name: title,
        slug,
        subChapters: [],
      }
    }
  })

  return Object.values(parents)
}

export async function getLawChapterList(): Promise<Array<LawChapter>> {
  const rawLawChapters = await DB_LawChapter.findAll({
    order: [['slug', 'ASC']],
  })

  let lastParent = ''
  return rawLawChapters.map(({ title, slug, parentId }): LawChapter => {
    if (!parentId) {
      lastParent = title
    }

    return {
      name: !parentId ? title : lastParent + ' - ' + title,
      slug,
    }
  })
}

type RegulationLawChapterRow = Pick<DB_LawChapter, 'title' | 'slug'> & {
  parentTitle: DB_LawChapter['title']
}

const toLawChapter = ({
  title,
  slug,
  parentTitle,
}: RegulationLawChapterRow): LawChapter => ({
  name: parentTitle ? parentTitle + ' — ' + title : title,
  slug,
})

export async function getRegulationLawChapters(
  regulationId: number,
): Promise<Array<LawChapter>> {
  const rawLawChapters = await db.query<RegulationLawChapterRow>(
    `
        SELECT l.title, l.slug, pl.title AS parentTitle FROM LawChapter AS l
        RIGHT JOIN Regulation_LawChapter AS rl ON l.id = rl.chapterId
        LEFT JOIN LawChapter AS pl ON l.parentId = pl.id
        WHERE rl.regulationId = :regulationId
        ORDER BY l.slug, l.id
      `,
    {
      replacements: { regulationId },
      type: QueryTypes.SELECT,
    },
  )

  return rawLawChapters.map(toLawChapter)
}

/**
 * Gets the law chapters of many regulations with one query.
 * Each list is the same as `getRegulationLawChapters` gives for that id.
 */
export async function getLawChaptersByRegulationId(
  regulationIds: ReadonlyArray<number>,
): Promise<Map<number, Array<LawChapter>>> {
  const chaptersById = new Map<number, Array<LawChapter>>(
    regulationIds.map((id) => [Number(id), []]),
  )
  if (!chaptersById.size) {
    return chaptersById
  }

  const rows = await db.query<
    RegulationLawChapterRow & { regulationid: number }
  >(
    `
        SELECT rl.regulationId, l.title, l.slug, pl.title AS parentTitle FROM LawChapter AS l
        RIGHT JOIN Regulation_LawChapter AS rl ON l.id = rl.chapterId
        LEFT JOIN LawChapter AS pl ON l.parentId = pl.id
        WHERE rl.regulationId IN (:regulationIds)
        ORDER BY l.slug, l.id
      `,
    {
      replacements: { regulationIds: [...chaptersById.keys()] },
      type: QueryTypes.SELECT,
    },
  )

  // The driver gives bigint columns as strings, and the two id columns need not
  // have the same type.
  rows.forEach((row) => {
    chaptersById.get(Number(row.regulationid))?.push(toLawChapter(row))
  })

  return chaptersById
}
