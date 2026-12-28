import { DB_Ministry, DB_Regulation } from '../models'
import { Ministry } from '../routes/types'

export async function getAllMinistries() {
  const ministries = await DB_Ministry.findAll({
    order: [
      ['order', 'ASC'],
      ['name', 'ASC'],
      ['slug', 'DESC'],
    ],
  })

  return ministries.map((m) => m.get())
}

export const getMinistry = (id: DB_Regulation['ministryid']) =>
  id
    ? (DB_Ministry.findOne({ where: { id } }) as Promise<DB_Ministry>).then(
        ({ slug, name }): Ministry => ({ slug, name }),
      )
    : Promise.resolve(undefined)
