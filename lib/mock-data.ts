export type Currency = 'USD' | 'ZiG';
export type ProductStatus = 'In stock' | 'Low stock' | 'Out of stock' | 'Expiring soon';

export type Product = {
  id: string;
  name: string;
  category: string;
  sku: string;
  barcode: string;
  buyingPrice: number;
  sellingPrice: number;
  stock: number;
  minimumStock: number;
  unit: string;
  supplier: string;
  color: string;
  expiry?: string;
};

export type Sale = {
  id: string;
  receipt: string;
  date: string;
  cashier: string;
  terminal: string;
  items: number;
  total: number;
  currency: Currency;
  payment: string;
  status: 'Completed' | 'Refunded';
  productIds: string[];
};

export type Supplier = {
  id: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  purchases: number;
  outstanding: number;
  lastPurchase: string;
  status: 'Active' | 'On hold';
};

export type Purchase = {
  id: string;
  reference: string;
  supplier: string;
  date: string;
  products: number;
  total: number;
  paid: number;
  received: 'Received' | 'Partial' | 'Pending';
  payment: 'Paid' | 'Part paid' | 'Unpaid';
};

export type Expense = { id: string; description: string; category?: string; amount: number; currency: Currency; date: string; account: string; status: 'Paid' | 'Pending'; };
export type Employee = { id: string; name: string; role: string; email: string; phone: string; branch: string; status: 'Active' | 'Suspended'; lastActive: string; initials: string; color: string };
export type Activity = { id: string; title: string; detail: string; time: string; tone: 'green' | 'blue' | 'orange' | 'purple' };

const productSeed: Array<[string, string, number, number, number, string, string]> = [
  ['Mazoe Orange Crush 2L', 'Beverages', 2.15, 3.5, 44, 'Beverages', '#e4f3d5'],
  ['Coca-Cola 500ml', 'Beverages', 0.75, 1.25, 86, 'Delta Beverages', '#f7e3e1'],
  ['Dairibord Full Cream Milk 1L', 'Dairy', 1.2, 1.8, 14, 'Dairibord', '#e8eef8'],
  ['White Sugar 2kg', 'Groceries', 1.85, 2.65, 73, 'National Foods', '#f8f0cf'],
  ['Cooking Oil 2L', 'Groceries', 3.9, 5.2, 9, 'Surface Wilmar', '#e9e4f7'],
  ['Roller Meal 10kg', 'Groceries', 5.6, 7.5, 4, 'National Foods', '#f7e7d8'],
  ['Rice 5kg', 'Groceries', 5.25, 7.2, 37, 'Blue Ribbon', '#e4f3d5'],
  ['White Bread', 'Bakery', 0.95, 1.4, 28, 'Bakers Inn', '#f7edce'],
  ['Eggs 30 Pack', 'Dairy', 4.1, 5.75, 6, 'Goromonzi Farms', '#f8e7e4'],
  ['Laundry Soap 1kg', 'Household', 1.8, 2.8, 31, 'Pioneer', '#e5edf6'],
  ['Bottled Water 500ml', 'Beverages', 0.35, 0.7, 112, 'Mega Pak', '#dff1f0'],
  ['Chicken Portions 2kg', 'Meat & Poultry', 5.8, 8.25, 19, 'Irvine’s', '#f8e4df'],
  ['Potatoes 2kg', 'Fresh Produce', 1.35, 2.25, 48, 'Mbare Fresh', '#e8f0dc'],
  ['Tomatoes 1kg', 'Fresh Produce', 1.1, 1.95, 16, 'Mbare Fresh', '#f8e3e0'],
  ['Peanut Butter 375g', 'Groceries', 2.2, 3.4, 23, 'National Foods', '#f4e6d0'],
  ['Cereal 500g', 'Groceries', 2.75, 4.25, 18, 'Nestle Zimbabwe', '#e6eff7'],
  ['Yoghurt 500ml', 'Dairy', 1.5, 2.35, 7, 'Dairibord', '#f0e5f4'],
  ['Beef Sausages 500g', 'Meat & Poultry', 3.9, 5.7, 12, 'Koala Park', '#f6e0dd'],
  ['Frozen Peas 1kg', 'Frozen Foods', 2.3, 3.6, 11, 'Probrands', '#e1f0dc'],
  ['Ice Cream 1L', 'Frozen Foods', 3.8, 5.5, 8, 'Dairibord', '#e8e2f3'],
  ['Toilet Paper 4 Pack', 'Household', 1.75, 2.9, 54, 'Hunyani', '#edf0df'],
  ['Dishwashing Liquid 750ml', 'Household', 1.45, 2.3, 20, 'Pioneer', '#e0edf1'],
  ['Bathing Soap 175g', 'Personal Care', 0.55, 0.95, 59, 'Pioneer', '#f6e8d6'],
  ['Toothpaste 100ml', 'Personal Care', 1.3, 2.1, 26, 'Colgate', '#e3edf6'],
  ['Shampoo 400ml', 'Personal Care', 2.9, 4.5, 13, 'P&G', '#ede4f4'],
  ['Potato Crisps 100g', 'Snacks', 0.8, 1.4, 42, 'Bakers Inn', '#f9ebcf'],
  ['Biscuits 200g', 'Snacks', 0.9, 1.6, 37, 'Lyons', '#e9f1df'],
  ['Chocolate Bar 80g', 'Snacks', 1.1, 1.95, 21, 'Cadbury', '#f2e1dd'],
  ['Energy Drink 500ml', 'Beverages', 1.2, 2, 33, 'Delta Beverages', '#e2edf4'],
  ['Instant Coffee 100g', 'Groceries', 3.2, 4.8, 15, 'Nestle Zimbabwe', '#eee5d9'],
  ['Black Tea 100 Bags', 'Groceries', 2.4, 3.6, 10, 'Tanganda', '#e2f0df'],
  ['Baked Beans 410g', 'Groceries', 0.9, 1.45, 40, 'National Foods', '#f8e4df'],
  ['Corned Beef 340g', 'Groceries', 2.1, 3.3, 17, 'Koala Park', '#e8e3f3'],
  ['Tomato Sauce 500ml', 'Groceries', 1.1, 1.85, 32, 'Pioneer', '#f6e9cf'],
  ['Mayonnaise 500ml', 'Groceries', 2.2, 3.5, 14, 'Pioneer', '#e5f0e1'],
  ['Margarine 500g', 'Dairy', 1.4, 2.2, 24, 'Bakers Inn', '#f6e4de'],
  ['Cheese 250g', 'Dairy', 2.8, 4.2, 5, 'Dairibord', '#f4e9cb'],
  ['Chicken Stock Cubes', 'Groceries', 0.7, 1.2, 27, 'National Foods', '#e6eef5'],
  ['Bleach 1L', 'Household', 0.9, 1.5, 8, 'Pioneer', '#e2f0e0'],
  ['Surface Cleaner 750ml', 'Household', 1.4, 2.25, 11, 'Pioneer', '#ede4f1'],
  ['Baby Diapers Medium', 'Personal Care', 5.5, 8.2, 18, 'P&G', '#e8eff4'],
  ['Body Lotion 400ml', 'Personal Care', 2.5, 3.9, 9, 'P&G', '#f5e5dd'],
  ['Mangoes 1kg', 'Fresh Produce', 1.4, 2.4, 25, 'Mbare Fresh', '#f7edcc'],
  ['Bananas 1kg', 'Fresh Produce', 1, 1.7, 34, 'Mbare Fresh', '#e4f0d8'],
  ['Spinach Bundle', 'Fresh Produce', 0.45, 0.9, 18, 'Mbare Fresh', '#e1efdd'],
  ['Frozen Fish 1kg', 'Frozen Foods', 4.4, 6.6, 7, 'Probrands', '#e1ebf5'],
  ['French Fries 1kg', 'Frozen Foods', 2.7, 4.1, 20, 'Probrands', '#f7e8ce'],
  ['Samosa 10 Pack', 'Bakery', 1.8, 2.8, 22, 'Bakers Inn', '#f5e0dc'],
  ['Muffins 4 Pack', 'Bakery', 1.3, 2.1, 3, 'Bakers Inn', '#e4f0e0'],
];

export const categories = ['All categories', 'Groceries', 'Beverages', 'Dairy', 'Meat & Poultry', 'Bakery', 'Fresh Produce', 'Household', 'Personal Care', 'Frozen Foods', 'Snacks'];
export const paymentMethods = ['USD cash', 'ZiG cash', 'Bank card', 'EcoCash', 'OneMoney', 'Bank transfer'];

export const products: Product[] = productSeed.map(([name, category, buyingPrice, sellingPrice, stock, supplier, color], index) => ({
  id: `prod-${index + 1}`,
  name,
  category,
  sku: `RET-${String(index + 1).padStart(4, '0')}`,
  barcode: `600${String(100000 + index * 371).padStart(6, '0')}`,
  buyingPrice,
  sellingPrice,
  stock,
  minimumStock: index % 5 === 0 ? 15 : 10,
  unit: index % 3 === 0 ? 'pack' : 'each',
  supplier,
  color,
  expiry: index % 7 === 0 ? '14 Jan 2027' : undefined,
}));

const supplierNames = ['National Foods', 'Delta Beverages', 'Dairibord', 'Pioneer Corporation', 'Mbare Fresh Produce', 'Bakers Inn', 'Probrands', 'Surface Wilmar'];
export const suppliers: Supplier[] = supplierNames.map((name, index) => ({ id: `sup-${index + 1}`, name, contact: ['Tinashe Moyo', 'Rudo Chikore', 'Farai Ncube', 'Tendai Mlambo'][index % 4], phone: `+263 77 ${String(120 + index * 37).padStart(3, '0')} ${String(4100 + index * 81)}`, email: `orders@${name.toLowerCase().replaceAll(' ', '')}.co.zw`, purchases: 2800 + index * 1640, outstanding: index % 3 === 0 ? 820 + index * 90 : 0, lastPurchase: `${18 - index} Dec 2026`, status: index === 6 ? 'On hold' : 'Active' }));

export const employees: Employee[] = [
  ['EMP-001', 'Tatenda Moyo', 'Business owner', 'tatenda@retailos.co.zw', '+263 77 241 8801', 'Main Branch', 'Active', 'Just now', 'TM', '#dcefd6'],
  ['EMP-002', 'Rudo Chikore', 'Manager', 'rudo@retailos.co.zw', '+263 77 241 8802', 'Main Branch', 'Active', '12 min ago', 'RC', '#e5edf7'],
  ['EMP-003', 'Brian Ncube', 'Cashier', 'brian@retailos.co.zw', '+263 77 241 8803', 'Main Branch', 'Active', '4 min ago', 'BN', '#f3e6d1'],
  ['EMP-004', 'Nyasha Dube', 'Cashier', 'nyasha@retailos.co.zw', '+263 77 241 8804', 'Main Branch', 'Active', '28 min ago', 'ND', '#f0e0e3'],
  ['EMP-005', 'Farai Mlambo', 'Stock clerk', 'farai@retailos.co.zw', '+263 77 241 8805', 'Main Branch', 'Active', '1 hr ago', 'FM', '#e1eef0'],
  ['EMP-006', 'Tendai Sibanda', 'Accountant', 'tendai@retailos.co.zw', '+263 77 241 8806', 'Main Branch', 'Active', '2 hrs ago', 'TS', '#e9e2f1'],
  ['EMP-007', 'Chipo Zhou', 'Stock clerk', 'chipo@retailos.co.zw', '+263 77 241 8807', 'Main Branch', 'Active', 'Yesterday', 'CZ', '#f4e8ce'],
  ['EMP-008', 'Munashe Gumbo', 'Cashier', 'munashe@retailos.co.zw', '+263 77 241 8808', 'Main Branch', 'Suspended', '3 days ago', 'MG', '#e4e8e3'],
].map(([id, name, role, email, phone, branch, status, lastActive, initials, color]) => ({ id, name, role, email, phone, branch, status: status as Employee['status'], lastActive, initials, color }));

export const purchases: Purchase[] = Array.from({ length: 20 }, (_, index) => ({
  id: `purchase-${index + 1}`,
  reference: `PO-${String(2600 + index).padStart(5, '0')}`,
  supplier: supplierNames[index % supplierNames.length],
  date: `${String((index % 24) + 1).padStart(2, '0')} Dec 2026`,
  products: 3 + (index % 8),
  total: 420 + index * 137,
  paid: index % 3 === 0 ? 420 + index * 137 : 150 + index * 42,
  received: index % 5 === 0 ? 'Pending' : index % 4 === 0 ? 'Partial' : 'Received',
  payment: index % 3 === 0 ? 'Paid' : index % 3 === 1 ? 'Part paid' : 'Unpaid',
}));

export const sales: Sale[] = Array.from({ length: 100 }, (_, index) => {
  const product = products[(index * 7) % products.length];
  return { id: `sale-${index + 1}`, receipt: `RCPT-${String(90000 + index).padStart(6, '0')}`, date: `${String((index % 27) + 1).padStart(2, '0')} Dec 2026, ${String(8 + (index % 10)).padStart(2, '0')}:${String((index * 13) % 60).padStart(2, '0')}`, cashier: employees[2 + index % 5].name, terminal: `Till ${1 + (index % 3)}`, items: 2 + (index % 9), total: 28 + (index * 19) % 210, currency: index % 6 === 0 ? 'ZiG' : 'USD', payment: paymentMethods[index % paymentMethods.length], status: index === 7 ? 'Refunded' : 'Completed', productIds: [product.id, products[(index * 3 + 4) % products.length].id] };
});

export const expenses: Expense[] = [
  { id: 'exp-1', description: 'December shop rent', category: 'Rent', amount: 780, currency: 'USD', date: '01 Dec 2026', account: 'USD bank account', status: 'Paid' },
  { id: 'exp-2', description: 'Staff salaries — week 3', category: 'Salaries', amount: 620, currency: 'USD', date: '20 Dec 2026', account: 'USD bank account', status: 'Paid' },
  { id: 'exp-3', description: 'ZESA electricity token', category: 'Electricity', amount: 185, currency: 'USD', date: '18 Dec 2026', account: 'USD cash register', status: 'Paid' },
  { id: 'exp-4', description: 'Delivery vehicle fuel', category: 'Transport', amount: 96, currency: 'USD', date: '22 Dec 2026', account: 'USD cash register', status: 'Paid' },
  { id: 'exp-5', description: 'Internet and POS connectivity', category: 'Internet', amount: 75, currency: 'USD', date: '23 Dec 2026', account: 'USD bank account', status: 'Pending' },
  { id: 'exp-6', description: 'Cold room maintenance', category: 'Maintenance', amount: 140, currency: 'USD', date: '24 Dec 2026', account: 'USD cash register', status: 'Paid' },
  { id: 'exp-7', description: 'Night security services', category: 'Security', amount: 230, currency: 'USD', date: '25 Dec 2026', account: 'USD bank account', status: 'Paid' },
  { id: 'exp-8', description: 'Local radio promotion', category: 'Marketing', amount: 120, currency: 'USD', date: '26 Dec 2026', account: 'USD cash register', status: 'Pending' },
  ...Array.from({ length: 7 }, (_, index) => ({ id: `exp-${index + 9}`, description: ['Water bill', 'Cleaning supplies', 'Packaging materials', 'Till paper rolls'][index % 4], category: ['Water', 'Household', 'Miscellaneous', 'Miscellaneous'][index % 4], amount: 28 + index * 11, currency: 'USD' as Currency, date: `${String(4 + index).padStart(2, '0')} Dec 2026`, account: 'USD cash register', status: 'Paid' as const })),
];

export const activities: Activity[] = [
  { id: 'a1', title: 'Stock received from National Foods', detail: 'PO-02604 · 18 items added', time: '12 min ago', tone: 'green' },
  { id: 'a2', title: 'POS transaction completed', detail: 'RCPT-090093 · $84.50 at Till 2', time: '25 min ago', tone: 'blue' },
  { id: 'a3', title: 'New product registered', detail: 'Frozen Fish 1kg · by Farai Mlambo', time: '48 min ago', tone: 'purple' },
  { id: 'a4', title: 'Expense recorded', detail: 'Cold room maintenance · $140.00', time: '1 hr ago', tone: 'orange' },
  { id: 'a5', title: 'Stock adjustment approved', detail: '3 × Muffins 4 Pack marked damaged', time: '2 hrs ago', tone: 'green' },
];

export const chartData = [
  { label: '06 Dec', revenue: 3200, profit: 1180 }, { label: '08 Dec', revenue: 4100, profit: 1540 }, { label: '10 Dec', revenue: 3600, profit: 1290 }, { label: '12 Dec', revenue: 5200, profit: 1980 }, { label: '14 Dec', revenue: 4700, profit: 1710 }, { label: '16 Dec', revenue: 6100, profit: 2380 }, { label: '18 Dec', revenue: 5600, profit: 2140 }, { label: '20 Dec', revenue: 6800, profit: 2600 }, { label: '22 Dec', revenue: 5900, profit: 2230 }, { label: '24 Dec', revenue: 7300, profit: 2860 }, { label: '26 Dec', revenue: 6840, profit: 2560 }, { label: '28 Dec', revenue: 8120, profit: 3070 },
];
export const categoryData = [{ name: 'Groceries', value: 31, color: '#174a24' }, { name: 'Beverages', value: 22, color: '#a3e635' }, { name: 'Fresh produce', value: 16, color: '#76a96f' }, { name: 'Dairy', value: 13, color: '#bdd7e9' }, { name: 'Other', value: 18, color: '#e6ebe4' }];
export type UserRole = 'Business Owner' | 'Worker';
export type RequestType = 'New Product' | 'New Stock' | 'Expense';
export type RequestStatus = 'Pending Approval' | 'Approved' | 'Rejected';
export type ApprovalRequest = {
  id: string;
  type: RequestType;
  description: string;
  submittedBy: string;
  submittedAt: string;
  amount?: number;
  currency?: Currency;
  status: RequestStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  payload: { product?: Product; productId?: string; quantity?: number; buyingPrice?: number; totalCost?: number; expense?: Omit<Expense, 'id' | 'status'> };
};
export type Creditor = { id: string; name: string; phone?: string; description: string; originalAmount: number; paidAmount: number; currency: Currency; createdDate: string; dueDate?: string; notes?: string };
export type CreditorRepayment = { id: string; creditorId: string; amount: number; currency: Currency; account: string; date: string; notes?: string };
export type Notification = { id: string; title: string; detail: string; role: UserRole; read: boolean; requestId?: string; tone: 'amber' | 'green' | 'red' | 'blue' };
export const accounts = [{ name: 'USD cash register', type: 'Cash register', currency: 'USD' as Currency, balance: 2840, inflows: 12450, outflows: 10220 }, { name: 'ZiG cash register', type: 'Cash register', currency: 'ZiG' as Currency, balance: 18450, inflows: 82300, outflows: 63800 }, { name: 'Main USD bank account', type: 'Bank account', currency: 'USD' as Currency, balance: 12680, inflows: 18900, outflows: 9230 }, { name: 'EcoCash account', type: 'Mobile money', currency: 'USD' as Currency, balance: 1940, inflows: 4850, outflows: 2910 }, { name: 'Business cash safe', type: 'Cash safe', currency: 'USD' as Currency, balance: 4220, inflows: 6100, outflows: 1880 }];
export const creditors: Creditor[] = [
  { id: 'cred-1', name: 'Mbare Fresh Produce', phone: '+263 77 340 1180', description: 'Fresh produce delivery balance', originalAmount: 1240, paidAmount: 420, currency: 'USD', createdDate: '18 Dec 2026', dueDate: '05 Jan 2027' },
  { id: 'cred-2', name: 'Pioneer Corporation', phone: '+263 77 228 6104', description: 'Household goods invoice', originalAmount: 860, paidAmount: 0, currency: 'USD', createdDate: '22 Dec 2026', dueDate: '02 Jan 2027' },
  { id: 'cred-3', name: 'Tendai Mlambo', phone: '+263 71 450 9921', description: 'Short-term working capital', originalAmount: 600, paidAmount: 200, currency: 'USD', createdDate: '10 Dec 2026' },
];
export const initialApprovalRequests: ApprovalRequest[] = [
  { id: 'REQ-1042', type: 'New Stock', description: 'Add 24 cases of Dairibord Full Cream Milk 1L', submittedBy: 'Brian Ncube', submittedAt: '28 Dec 2026, 13:48', amount: 28.8, currency: 'USD', status: 'Pending Approval', payload: { productId: 'prod-3', quantity: 24, buyingPrice: 1.2, totalCost: 28.8 } },
  { id: 'REQ-1041', type: 'Expense', description: 'Paid for delivery fuel', submittedBy: 'Nyasha Dube', submittedAt: '28 Dec 2026, 12:31', amount: 45, currency: 'USD', status: 'Pending Approval', payload: { expense: { description: 'Paid for delivery fuel', currency: 'USD', amount: 45, date: '28 Dec 2026', account: 'USD cash register' } } },
  { id: 'REQ-1040', type: 'New Product', description: 'Register Sunfresh Orange Juice 1L', submittedBy: 'Brian Ncube', submittedAt: '27 Dec 2026, 16:09', amount: 48, currency: 'USD', status: 'Pending Approval', payload: { product: { id: 'pending-sunfresh', name: 'Sunfresh Orange Juice 1L', category: 'Beverages', sku: 'RET-NEW', barcode: '600000099', buyingPrice: 1.6, sellingPrice: 2.5, stock: 30, minimumStock: 10, unit: 'each', supplier: 'Proposed by worker', color: '#e4f3d5' } } },
];
export const initialNotifications: Notification[] = [
  { id: 'note-1', title: '3 requests need review', detail: 'New product, stock and expense requests are waiting.', role: 'Business Owner', read: false, tone: 'amber' },
  { id: 'note-2', title: 'Low stock alert', detail: 'Muffins 4 Pack has 3 units remaining.', role: 'Business Owner', read: false, tone: 'amber' },
  { id: 'note-3', title: 'Request approved', detail: 'Your stock request was approved.', role: 'Worker', read: true, requestId: 'REQ-1038', tone: 'green' },
];

export const statusForProduct = (product: Product): ProductStatus => product.stock === 0 ? 'Out of stock' : product.expiry ? 'Expiring soon' : product.stock <= product.minimumStock ? 'Low stock' : 'In stock';
export const formatMoney = (amount: number, currency = 'USD'): string => `${currency === 'USD' ? '$' : 'ZiG '}${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const averageMargin = (product: Product): number => Math.round(((product.sellingPrice - product.buyingPrice) / product.sellingPrice) * 100);
