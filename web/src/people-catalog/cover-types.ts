import type { SearchImage } from '../photo-browsing/search-result'

export type CatalogCover = {
  personId:string
  coverPhotoId:string
  coverImageUrl:string
  coverThumbnail:string
  coverSourceUrl:string
  coverSourceTitle:string
  coverMatchStatus:'confirmed'|'pending'
  coverUpdatedAt:string
  coverLocked:boolean
  coverMode:'auto'|'manual'
  thumbnails?:{url:string;width:number}[]
  image?:SearchImage
  license?:string
  author?:string
}
export type CoverStatus='pending'|'searching'|'evaluating'|'completed'|'skipped'|'no_result'|'failed'|'pending_confirmation'
export type CoverTask={personId:string;name:string;status:CoverStatus;attempts:number;reason?:string;candidates?:CatalogCover[]}
export type CoverQueue={
  id:'active';generation:string;state:'paused'|'running'|'stopped'|'done';tasks:CoverTask[];
  refreshAuto:boolean;skipHidden:boolean;concurrency:number;provider?:'union'|'commons';reason?:string;lease?:{token:string;until:number}
}
