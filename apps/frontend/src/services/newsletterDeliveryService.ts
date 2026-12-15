import { adminApi, adminRpc } from '@/services/backendApi'
import type {
  DeliveryAudienceRecipient,
  DeliveryAudienceSelection,
  DeliveryAudienceSummary,
  NewsletterDeliveryBatch,
  NewsletterDeliveryRecipient,
  PublishDeliveryRequest,
  ResendDeliveryRequest,
} from '@/types/emailDelivery'
import type { PersonalizationInputTemplate, PersonalizationWarning } from '@/types/personalization'

class NewsletterDeliveryService {
  previewAudience(selection?: DeliveryAudienceSelection): Promise<DeliveryAudienceSummary> {
    return adminRpc('newsletterDelivery', 'previewAudience', [selection])
  }

  resolveAudience(
    selection?: DeliveryAudienceSelection,
    options?: { constrainedFamilyIds?: string[] },
  ): Promise<DeliveryAudienceSummary & { recipients: DeliveryAudienceRecipient[] }> {
    return adminRpc('newsletterDelivery', 'resolveAudience', [selection, options])
  }

  resolveActiveTemplate(): Promise<PersonalizationInputTemplate | undefined> {
    return adminRpc('newsletterDelivery', 'resolveActiveTemplate')
  }

  resolveTemplateInputForPreview(templateId: string): Promise<PersonalizationInputTemplate | undefined> {
    return adminRpc('newsletterDelivery', 'resolveTemplateInputForPreview', [templateId])
  }

  async previewPersonalizationForFamily(args: {
    newsletterId: string
    familyId: string
    templateId?: string
  }): Promise<{
    renderedSubject: string
    renderedBody: string
    warnings: PersonalizationWarning[]
    template: PersonalizationInputTemplate | undefined
    guardianEmail: string | null
  }> {
    return adminApi.previewNewsletterEmail(args) as Promise<{
      renderedSubject: string
      renderedBody: string
      warnings: PersonalizationWarning[]
      template: PersonalizationInputTemplate | undefined
      guardianEmail: string | null
    }>
  }

  async createPublishBatch(request: PublishDeliveryRequest): Promise<NewsletterDeliveryBatch> {
    const result = await adminApi.publishAndDeliver(request)
    return result.batch
  }

  createResendBatch(request: ResendDeliveryRequest): Promise<NewsletterDeliveryBatch> {
    return adminApi.createResendBatch(request)
  }

  listBatchesForNewsletter(newsletterId: string): Promise<NewsletterDeliveryBatch[]> {
    return adminRpc('newsletterDelivery', 'listBatchesForNewsletter', [newsletterId])
  }

  listBatchRecipients(batchId: string): Promise<NewsletterDeliveryRecipient[]> {
    return adminApi.listDeliveryRecipients(batchId)
  }

  fetchBatch(batchId: string): Promise<NewsletterDeliveryBatch> {
    return adminRpc('newsletterDelivery', 'fetchBatch', [batchId])
  }
}

export const newsletterDeliveryService = new NewsletterDeliveryService()
