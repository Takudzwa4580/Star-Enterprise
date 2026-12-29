export interface Scope { businessId: 'star'; branchId: 'main' }
export interface UserProfile extends Scope {
  uid: string; name: string; email: string; phone: string
  role: 'owner' | 'worker'; active: boolean
}
export interface Money { currency: string; minor: number }
export interface Product extends Scope {
  name: string; sku: string; barcode: string; category: string
  sellingPrice: Money; quantityMilli: number; active: boolean
}
export interface ProductFinancials extends Scope {
  value: Money; averageCostMicros: string
}
export interface Receipt extends Scope {
  actorUid: string; lines: { productId: string; quantityMilli: number; price: Money }[]
  total: Money
}
export interface SaleFinancials extends Scope {
  costs: { productId: string; cost: Money }[]
  conversion: { base: string; quote: string; numerator: string; denominator: string }
}
