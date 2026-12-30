import { PartnerSwaggerModule } from './modules/swagger/partner.swagger.module'
import { SetupSwaggerOptions } from './setupSwaggerDocument'

export const SWAGGER_CONFIG: SetupSwaggerOptions[] = [
  {
    swaggerPath: 'swagger/partner',
    swaggerTitle: 'Directorate of Equality — Partner API',
    swaggerDescription:
      'Public API for third-party submission of equality and salary reports. ' +
      'Intended for payroll and HR systems submitting on behalf of an employer, ' +
      'authenticated either with a company key (`doe_…`) issued for that employer, ' +
      'or with a vendor client key (`doev_…`) acting for every employer that has ' +
      'delegated to the vendor — see section D of the integration guide.\n\n' +
      '## Ids\n\n' +
      'Three fields hold ids of your own:\n\n' +
      '| Field | Names | Required | Sent again |\n' +
      '| --- | --- | --- | --- |\n' +
      '| `providerId` | one report submission | yes | returns the report already filed |\n' +
      '| `externalId` | a scoring model, or a criterion, sub-criterion, step or job in it | no, our `id` always works | `409` when creating or changing something else, `400` for a step repeated within one scale |\n' +
      '| `ordinal` | one employee within a filing | yes | `400` if two employees share one |\n\n' +
      'Despite its name, `providerId` does not identify you as a provider. It is the id you give each submission, and the one you use to read the report back.',
    tag: 'Partner API',
    modules: [PartnerSwaggerModule],
    autoTagControllers: true,
  },
]
