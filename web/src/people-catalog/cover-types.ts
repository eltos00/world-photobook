import type { SearchImage } from '../photo-browsing/search-result'

export type CatalogCover = {
  personId:string
  coverPhotoId:string
  coverImageUrl:string
  coverThumbnail:string
  coverSourceUrl:string
  coverSourceTitle:string
  coverMatchStatus:'confirmed'|'probable'|'pending'
  coverUpdatedAt:string
  coverLocked:boolean
  coverMode:'auto'|'manual'
  thumbnails?:{url:string;width:number}[]
  image?:SearchImage
  license?:string
  author?:string
  needsRepair?:boolean
}
export type CoverStatus='pending'|'searching'|'evaluating'|'writing'|'completed'|'skipped'|'no_result'|'failed'|'pending_confirmation'
export type CoverFailure='existing'|'hidden'|'missing'|'locked'|'search'|'image'|'storage'|'timeout'|'cached'|'user'
export type CoverDiagnostic={
  provider:string;query:string;status:string;ms:number;count:number
  rejected?:Record<string,number>
}
export type CoverTask={
  personId:string;name:string;status:CoverStatus;attempts:number;ignoreCache?:boolean;reason?:string;failure?:CoverFailure
  candidates?:CatalogCover[];diagnostics?:CoverDiagnostic[];source?:string;decoded?:boolean;stored?:boolean
  card?:'waiting'|'displayed'|'failed';coverUpdatedAt?:string
}
export type CoverQueue={
  id:'active';generation:string;state:'paused'|'running'|'stopped'|'done';tasks:CoverTask[];
  refreshAuto:boolean;skipHidden:boolean;concurrency:number;provider?:'union'|'commons';reason?:string;lease?:{token:string;until:number}
  resumeAfter?:number;adaptiveLimit?:number
}
export const workingCoverStatuses:CoverStatus[]=['searching','evaluating','writing']
export function isActiveCover(status:CoverStatus) {return workingCoverStatuses.includes(status)}
