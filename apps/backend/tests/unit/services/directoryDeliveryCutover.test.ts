import {beforeEach,describe,it,expect,vi} from 'vitest'
import {createCmsMemoryStore} from '../../helpers/cmsMemoryStore'
const h=vi.hoisted(()=>({store:null as ReturnType<typeof createCmsMemoryStore>|null,query:vi.fn()}))
vi.mock('#/lib/supabase',()=>({getSupabaseClient:()=>({from:(name:string)=>{if(['families','classes','user_roles','family_enrollment','student_class_enrollment'].includes(name))throw new Error('retired table accessed');return h.store!.from(name)}})}))
vi.mock('#/lib/db',()=>({query:h.query}))
import {withIdentityDirectory} from '#/services/identityDirectory'
import {backendEmailPlatformService} from '#/services/emailPlatform/backendEmailPlatformService'
import {newsletterDeliveryService} from '#/services/newsletterDeliveryService'
import {replaceEmailStorageTokens} from '#/utils/contentParser'
import {verifyMediaToken} from '#/services/r2MediaService'
const graph={people:[{id:'s',displayName:'Student',kind:'student' as const}],families:[{id:'f',code:'F',displayName:'Family'},{id:'friend',code:'FRIEND',displayName:'Friend'}],classes:[{id:'c',code:'C',displayName:'Class'}],familyMemberships:[{familyId:'f',personId:'s',relationship:'child' as const}],classMemberships:[{personId:'s',classId:'c',relationship:'student' as const}]}
const context={directory:async()=>graph,contacts:async()=>[{personId:'p',displayName:'Parent',email:'parent@example.test',families:[{familyId:'f',familyCode:'F',classIds:['c'],classCodes:['C']}]}],sessionId:'hash'}
beforeEach(()=>{h.store=createCmsMemoryStore();h.query.mockResolvedValue({rows:[{legacy_id:'old-class',auth_id:'c'}]})})
describe('delivery after identity table retirement',()=>{
 it('defaults an Auth-discovered family to subscribed when it has no explicit opt-out',async()=>{
 const r=await withIdentityDirectory(context,()=>newsletterDeliveryService.resolveAudience({mode:'family',familyId:'f'}));expect(r.eligibleCount).toBe(1);expect(r.recipients[0]).toMatchObject({eligibilityStatus:'eligible',subscriptionStatus:'subscribed',parentId:'p'})
 })
 it('keeps an explicit unsubscribe out of the Auth-derived count',async()=>{
 h.store!.rows('newsletter_family_preferences').push({family_id:'preference-family',auth_family_id:'f',newsletter_subscription_status:'unsubscribed'})
 const r=await withIdentityDirectory(context,()=>newsletterDeliveryService.resolveAudience({mode:'family',familyId:'f'}));expect(r.eligibleCount).toBe(0);expect(r.recipients[0].eligibilityReason).toBe('not_subscribed')
 })
 it('keeps an explicit pending preference out of the Auth-derived count',async()=>{
 h.store!.rows('newsletter_family_preferences').push({family_id:'preference-family',auth_family_id:'f',newsletter_subscription_status:'pending'})
 const r=await withIdentityDirectory(context,()=>newsletterDeliveryService.resolveAudience({mode:'family',familyId:'f'}));expect(r.eligibleCount).toBe(0);expect(r.recipients[0]).toMatchObject({eligibilityStatus:'ineligible',eligibilityReason:'not_subscribed',subscriptionStatus:'unsubscribed'})
 })
 it('uses authorized contact and explicit class alias only with affirmative consent',async()=>{
 h.store!.rows('newsletter_family_preferences').push({family_id:'legacy-family',auth_family_id:'f',newsletter_subscription_status:'subscribed'})
 const r=await withIdentityDirectory(context,()=>newsletterDeliveryService.resolveAudience({mode:'classes',classIds:['old-class']}));expect(r.eligibleCount).toBe(1);expect(r.recipients[0]).toMatchObject({familyId:'f',parentId:'p',parentEmail:'parent@example.test',classIds:['c','old-class']})
 })
 it('maps a historical resend family ID to its current Auth family ID',async()=>{
  h.query.mockResolvedValueOnce({rows:[{legacy_id:'old-family',auth_id:'f'}]})
  const service=newsletterDeliveryService as unknown as {resolveAuthFamilyIds(ids:string[]):Promise<string[]>}
  await expect(withIdentityDirectory(context,()=>service.resolveAuthFamilyIds(['old-family']))).resolves.toEqual(['f'])
 })
 it('fails closed when a historical resend family ID has no Auth mapping',async()=>{
  h.query.mockResolvedValueOnce({rows:[]})
  const service=newsletterDeliveryService as unknown as {resolveAuthFamilyIds(ids:string[]):Promise<string[]>}
  await expect(withIdentityDirectory(context,()=>service.resolveAuthFamilyIds(['old-family']))).rejects.toThrow('cannot be resolved unambiguously')
 })
 it('fails closed when the contact authority is unavailable',async()=>{
 await expect(withIdentityDirectory({...context,contacts:async()=>{throw new Error('revoked')}},()=>newsletterDeliveryService.resolveAudience())).rejects.toThrow('revoked')
 })
})

describe('revocation during preparation',()=>{
 it('marks removed recipients terminal instead of leaving them pending',async()=>{
 const row={id:'recipient',family_id:'f',parent_id:'gone',parent_email:'old@example.test',send_status:'pending'}
 h.store!.rows('newsletter_delivery_batch_recipients').push(row)
 const service=newsletterDeliveryService as unknown as {loadGuardianInputs(rows:unknown[]):Promise<{guardians:unknown[]}>}
 const result=await withIdentityDirectory(context,()=>service.loadGuardianInputs([row]))
 expect(result.guardians).toEqual([]);expect(row).toMatchObject({send_status:'skipped',failure_reason:'recipient_access_or_address_changed'})
 })
 it('fails preparation if recording a removed recipient fails',async()=>{
 const original=h.store!.from
 h.store!.from=((name:string)=>name==='newsletter_delivery_batch_recipients'?{update:()=>({eq:()=>Promise.resolve({error:{message:'write failed'}})})}:original(name)) as typeof original
 const service=newsletterDeliveryService as unknown as {loadGuardianInputs(rows:unknown[]):Promise<unknown>}
 await expect(withIdentityDirectory(context,()=>service.loadGuardianInputs([{id:'r',family_id:'f',parent_id:'gone',parent_email:'old@example.test',send_status:'pending'}]))).rejects.toThrow('Could not record revoked recipient')
 })
 it('does not call Resend when directory scope changes after render',async()=>{
 const send=vi.spyOn(backendEmailPlatformService,'sendNewsletter')
 const service=newsletterDeliveryService as unknown as {sendPreparedBatchViaResend(input:unknown):Promise<unknown>}
 await expect(withIdentityDirectory(context,()=>service.sendPreparedBatchViaResend({batchId:'b',newsletterId:'n',expectedDirectory:JSON.stringify({...graph,classMemberships:[]}),recipients:[{parentId:'p',familyIds:['f'],parentEmail:'parent@example.test'}]}))).rejects.toThrow('Directory changed')
 expect(send).not.toHaveBeenCalled()
 })
 it('rechecks consent for every family before handing a merged email to Resend', async () => {
   h.store!.rows('newsletter_family_preferences').push({ auth_family_id: 'friend', newsletter_subscription_status: 'unsubscribed' })
   const send = vi.spyOn(backendEmailPlatformService, 'sendNewsletter')
   const directory = { ...graph, familyMemberships: [...graph.familyMemberships, { ...graph.familyMemberships[0], familyId: 'friend' }] }
   const contact = (await context.contacts())[0]
   const merged = { ...context, directory: async () => directory, contacts: async () => [{
     ...contact, families: [...contact.families, { ...contact.families[0], familyId: 'friend' }],
   }] }
   const service = newsletterDeliveryService as unknown as { sendPreparedBatchViaResend(input: unknown): Promise<void> }
   await expect(withIdentityDirectory(merged, () => service.sendPreparedBatchViaResend({
     batchId: 'b', newsletterId: 'n', expectedDirectory: JSON.stringify(directory),
     recipients: [{ parentId: 'p', familyIds: ['f', 'friend'], parentEmail: contact.email }],
   }))).rejects.toThrow('consent')
   expect(send).not.toHaveBeenCalled()
 })
 it('does not call Resend when contacts revoke during preparation',async()=>{
 const send=vi.spyOn(backendEmailPlatformService,'sendNewsletter')
 const service=newsletterDeliveryService as unknown as {sendPreparedBatchViaResend(input:unknown):Promise<unknown>}
 await expect(withIdentityDirectory({...context,contacts:async()=>[]},()=>service.sendPreparedBatchViaResend({batchId:'b',newsletterId:'n',expectedDirectory:JSON.stringify(graph),recipients:[{parentId:'p',familyIds:['f'],parentEmail:'parent@example.test'}]}))).rejects.toThrow('Recipient access')
 expect(send).not.toHaveBeenCalled()
 })
})

describe('preview after table retirement',()=>{
 it('previews a restricted TipTap thumbnail only for its family and keeps delivery approval separate', async () => {
   vi.stubEnv('MEDIA_STORAGE_ENVIRONMENT', 'staging')
   vi.stubEnv('MEDIA_R2_BUCKET', 'smz-cms-media-dev-staging')
   vi.stubEnv('MEDIA_API_ORIGIN', 'https://cms.example.test')
   vi.stubEnv('MEDIA_SIGNING_SECRET', 's'.repeat(64))
   try {
     const media = {
       id: 'asset', storage_path: 'staging/workshop.png', filename: 'workshop.png',
       file_type: 'image', mime_type: 'image/png', storage_environment: 'staging',
       storage_bucket: 'smz-cms-media-dev-staging',
     }
     h.query.mockImplementation(async (sql: string) => ({
       rows: sql.includes('media_files') ? [media] : [{ legacy_id: 'C6', auth_id: 'c' }],
     }))
     const src = `storage://media/${media.storage_path}`
     h.store!.rows('articles')[0].content = `<img data-storage-src="${src}" src=""><p>Workshop</p>`
     h.store!.rows('email_template_revisions')[0].blocks = [{
       type: 'class-article-feature', order: 1, visible: true, config: {}, bodyHtml: '<img src="{{article.image_url}}">',
     }]
     const preview = (familyId: string) => newsletterDeliveryService.previewPersonalizationForFamily({
       newsletterId: 'n1', familyId, directory: graph,
     })
     const restricted = await preview('f')
     expect(restricted.restrictedImages).toEqual(['workshop.png'])
     expect(restricted.renderedBody).not.toContain('article-placeholder')
     const token = restricted.renderedBody.match(/\/api\/media\/asset\/content\?token=([^"]+)/)?.[1]
     expect(await verifyMediaToken(media.id, token!)).toEqual(media)
     vi.useFakeTimers()
     vi.advanceTimersByTime(301_000)
     await expect(verifyMediaToken(media.id, token!)).rejects.toMatchObject({ status: 403 })
     vi.useRealTimers()
     const excluded = await preview('friend')
     expect(excluded.renderedBody).not.toContain('token=')
     expect(excluded.restrictedImages).toEqual([])
     await expect(replaceEmailStorageTokens(restricted.renderedBody)).rejects.toThrow('expiring')
     await expect(replaceEmailStorageTokens(`<img src="${src}">`)).rejects.toThrow('approval')

     const revision = h.store!.rows('email_template_revisions')[0]
     const blocks = revision.blocks
     revision.blocks = []
     const fullArticle = await preview('f')
     expect(fullArticle.renderedBody).toContain('<img src="https://cms.example.test/api/media/asset/content?token=')
     expect(fullArticle.renderedBody).not.toContain('data-storage-src')
     expect(fullArticle.restrictedImages).toEqual(['workshop.png'])
     revision.blocks = blocks

     Object.assign(media, { email_serving_enabled: true, email_approved_by: 'admin', email_approved_at: '2026-12-01' })
     const approved = await preview('f')
     expect(approved.restrictedImages).toEqual([])
     expect(approved.renderedBody).toContain('https://staging-media.smzwaldorf.com/media/asset.png')
     expect(approved.renderedBody).not.toContain('token=')
   } finally {
     vi.useRealTimers()
     vi.unstubAllEnvs()
   }
 })
 it('never makes a restricted article public through a shared placement', async () => {
   h.store!.tables.email_templates = []
   Object.assign(h.store!.rows('newsletter_articles')[0], { targeting_mode: 'shared', target_class_ids: [] })
   h.query.mockResolvedValue({ rows: [{ legacy_id: 'C6', auth_id: 'c' }] })
   const preview = (familyId: string) => newsletterDeliveryService.previewPersonalizationForFamily({ newsletterId: 'n1', familyId, directory: graph })
   expect((await preview('f')).renderedBody).toContain('Original note')
   const other = await preview('friend')
   expect(other.renderedBody).not.toContain('Original note')
   expect(other.renderedBody).not.toContain('article-one')
 })
 it('excludes the class article body and link for the other family',async()=>{
 h.store!.tables.email_templates=[]
 h.query.mockResolvedValue({rows:[{legacy_id:'C6',auth_id:'c'}]})
 const allowed=await newsletterDeliveryService.previewPersonalizationForFamily({newsletterId:'n1',familyId:'f',directory:graph})
 const excluded=await newsletterDeliveryService.previewPersonalizationForFamily({newsletterId:'n1',familyId:'friend',directory:graph})
 expect(allowed.renderedBody).toContain('Original note')
 expect(excluded.renderedBody).not.toContain('Original note')
 expect(excluded.renderedBody).not.toContain('article-one')
 })
})
