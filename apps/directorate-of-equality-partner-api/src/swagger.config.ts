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
      'New here? The [integration guide](https://github.com/DMR-is/dmr.is/blob/main/apps/directorate-of-equality-partner-api/docs/partner-api-guide.md) starts with a quick start, from a key to a filed salary report.\n\n' +
      '## Before the first salary report\n\n' +
      'A company needs an equality report that Jafnréttisstofa has approved and that is still in force, or an unexpired legacy certificate. To check, call `GET /partner/reports/salary/eligibility`:\n\n' +
      '| Answer | Meaning |\n' +
      '| --- | --- |\n' +
      '| `"eligible": true` | The company can file a salary report |\n' +
      '| `"eligible": false`, `"reason": "MISSING_EQUALITY_REPORT"` | File one with `POST /partner/reports/equality` and wait until it is approved |\n\n' +
      'Filing a salary report without one is a `404`, with the reason in `details`. Municipalities (sveitarfélög) are exempt.\n\n' +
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
