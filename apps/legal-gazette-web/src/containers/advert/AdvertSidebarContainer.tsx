import { AdvertPublicationModalContainer } from './AdvertPublicationModalContainer'

import { ChangeStatusButtons } from '#lg-web/components/buttons/ChangeStatusButtons'
import { EmployeeSelect } from '#lg-web/components/employee-select/EmployeeSelect'
import { AdvertFormStepper } from '#lg-web/components/Form/AdvertFormStepper'
import { AdvertSidebar } from '#lg-web/components/Form/FormSidebar'

type AdvertContainerProps = {
  advertId: string
}

export function AdvertSidebarContainer({ advertId }: AdvertContainerProps) {
  return (
    <AdvertSidebar>
      <EmployeeSelect advertId={advertId} />
      <ChangeStatusButtons
        advertId={advertId}
        previewSlot={<AdvertPublicationModalContainer advertId={advertId} />}
      />

      <AdvertFormStepper id={advertId} />
    </AdvertSidebar>
  )
}
