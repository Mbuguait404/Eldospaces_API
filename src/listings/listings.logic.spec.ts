import { BadRequestException } from '@nestjs/common';
import { ListingsService, isStale, toPublicListing, toManagedListing } from './listings.service';
import { CATEGORY_TRANSACTIONS } from '../common/types/enums';

const svc = new ListingsService({} as any, {} as any, {} as any, { listingRequiresApproval: false } as any);
const validate = (l: any) => (svc as any).validateBusiness(l);
const base = { category: 'apartment', transactionType: 'rent', pricePeriod: 'month' };

describe('listing business rules', () => {
  it('matches the category/transaction matrix', () => {
    expect(CATEGORY_TRANSACTIONS.land).toEqual(['sale']);
    expect(CATEGORY_TRANSACTIONS.bedsetter).toEqual(['rent']);
    expect(CATEGORY_TRANSACTIONS.short_stay).toEqual(['short_stay']);
  });
  it('accepts valid combinations', () => {
    expect(() => validate(base)).not.toThrow();
    expect(() => validate({ category: 'land', transactionType: 'sale', pricePeriod: 'total' })).not.toThrow();
    expect(() => validate({ category: 'short_stay', transactionType: 'short_stay', pricePeriod: 'night', shortStay: { maxGuests: 4 } })).not.toThrow();
  });
  it.each([
    [{ category: 'land', transactionType: 'rent', pricePeriod: 'month' }],
    [{ category: 'bedsetter', transactionType: 'sale', pricePeriod: 'total' }],
    [{ category: 'house', transactionType: 'short_stay', pricePeriod: 'night' }],
    [{ category: 'short_stay', transactionType: 'rent', pricePeriod: 'month' }],
    [{ category: 'land', transactionType: 'sale', pricePeriod: 'total', bedrooms: 2 }],
    [{ category: 'short_stay', transactionType: 'short_stay', pricePeriod: 'night' }],
    [{ category: 'short_stay', transactionType: 'short_stay', pricePeriod: 'month', shortStay: { maxGuests: 2 } }],
    [{ category: 'apartment', transactionType: 'sale', pricePeriod: 'month' }],
  ])('rejects invalid listing %j', (l) => expect(() => validate(l)).toThrow(BadRequestException));
});

describe('listing freshness (21 days)', () => {
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  it('is fresh at 20 days and stale at 22', () => {
    expect(isStale({ lastAvailabilityCheck: daysAgo(20) })).toBe(false);
    expect(isStale({ lastAvailabilityCheck: daysAgo(22) })).toBe(true);
  });
});

describe('public DTO privacy', () => {
  const doc = { _id: '507f1f77bcf86cd799439011', slug: 's', title: 't', exactAddress: 'Plot 12, Secret Rd', moderationStatus: 'approved', inquiriesCount: 9, reportsCount: 2, listerId: { _id: 'u1', name: 'Jane', isVerified: true, role: 'agent', passwordHash: 'x', email: 'j@x.test' }, location: { town: 'Eldoret' }, lastAvailabilityCheck: new Date() };
  it('never includes the exact address or internal fields', () => {
    const json = JSON.stringify(toPublicListing(doc));
    expect(json).not.toContain('Secret Rd');
    expect(json).not.toContain('exactAddress');
    expect(json).not.toContain('moderationStatus');
    expect(json).not.toContain('inquiriesCount');
    expect(json).not.toContain('passwordHash');
    expect(json).not.toContain('j@x.test');
  });
  it('managed (owner/admin) view does include the address', () => expect(toManagedListing(doc).exactAddress).toBe('Plot 12, Secret Rd'));
});

describe('listing image URL allow-list', () => {
  const mk = (cfg: any) => new ListingsService({} as any, {} as any, {} as any, cfg);
  const check = (s: ListingsService, urls: string[]) => (s as any).assertImageUrls(urls.map((url) => ({ url })));
  const prod: any = { isProd: true, apiPrefix: 'api/v1', cloudinary: { cloudName: 'demo' } };
  const dev: any = { isProd: false, apiPrefix: 'api/v1', cloudinary: {} };

  it('accepts only our Cloudinary account in production', () => {
    expect(() => check(mk(prod), ['https://res.cloudinary.com/demo/image/upload/v1/eldospaces/listings/a.jpg'])).not.toThrow();
    expect(() => check(mk(prod), ['https://res.cloudinary.com/other/image/upload/v1/a.jpg'])).toThrow(BadRequestException);
    expect(() => check(mk(prod), ['https://evil.example/pixel.gif'])).toThrow(BadRequestException);
    expect(() => check(mk(prod), ['/api/v1/uploads/public/a.png'])).toThrow(BadRequestException);
  });
  it('accepts local upload paths only outside production, without traversal', () => {
    expect(() => check(mk(dev), ['/api/v1/uploads/public/abc_123-x.png'])).not.toThrow();
    expect(() => check(mk(dev), ['/api/v1/uploads/public/../../etc/passwd'])).toThrow(BadRequestException);
    expect(() => check(mk(dev), ['https://evil.example/x.png'])).toThrow(BadRequestException);
  });
  it('treats no images as valid', () => { expect(() => check(mk(prod), [])).not.toThrow(); });
});
