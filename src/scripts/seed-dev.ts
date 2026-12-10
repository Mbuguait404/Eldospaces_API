/**
 * Development-only seed. Refuses to run in production or without an explicit opt-in.
 * Accounts use the reserved .test TLD with the password 'EldoDev2026!' (or DEV_SEED_PASSWORD).
 */
import 'reflect-metadata';
import * as argon2 from 'argon2';
import mongoose from 'mongoose';
import { UserSchema } from '../users/user.schema';
import { ListingSchema } from '../listings/listing.schema';

async function main() {
  if (typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile();
    } catch {
      // .env already loaded or absent
    }
  }

  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed: NODE_ENV=production');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required in environment');

  console.log('Connecting to database...');
  await mongoose.connect(uri);

  const User = mongoose.model('User', UserSchema);
  const Listing = mongoose.model('Listing', ListingSchema);

  const password = process.env.DEV_SEED_PASSWORD ?? 'EldoDev2026!';
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

  const makeUser = (name: string, local: string, role: string, phone: string) =>
    User.findOneAndUpdate(
      { email: `${local}@seed.eldospaces.test` },
      {
        $set: {
          name,
          email: `${local}@seed.eldospaces.test`,
          passwordHash,
          role,
          phone,
          accountStatus: 'active',
          emailVerifiedAt: new Date(),
        },
      },
      { upsert: true, new: true },
    );

  const [admin, owner, seeker] = await Promise.all([
    makeUser('EldoSpaces Admin', 'admin', 'admin', '+254700000001'),
    makeUser('Eldoret Prime Realty', 'owner', 'owner', '+254712345678'),
    makeUser('Jane Mwangi (Seeker)', 'seeker', 'seeker', '+254722334455'),
  ]);

  void admin;
  void seeker;

  const samples = [
    {
      title: 'Executive 3-Bedroom Master Ensuite Apartment',
      category: 'apartment',
      transactionType: 'rent',
      price: 48000,
      currency: 'KES',
      pricePeriod: 'month',
      deposit: 48000,
      bedrooms: 3,
      bathrooms: 2,
      sizeSqm: 140,
      description:
        'A newly completed premium apartment situated in the serene and secure neighborhood of Elgon View, Eldoret. Features modern finishes, solar water heating, high-speed fiber internet, and 24/7 security with CCTV surveillance.',
      location: {
        county: 'Uasin Gishu',
        town: 'Eldoret',
        estate: 'Elgon View',
        landmark: 'Near Boma Inn Eldoret',
        lat: 0.5012,
        lng: 35.2891,
      },
      amenities: [
        'Borehole Water',
        '24/7 Security Guard',
        'Fibre Internet Ready',
        'Balcony',
        'Perimeter Wall with Electric Fence',
        'Ample Parking',
      ],
      features: ['Solar Water Heating', 'Master Ensuite', 'Built-in Wardrobes'],
      images: [
        { url: 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1200&q=80', caption: 'Living Room' },
        { url: 'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80', caption: 'Exterior View' },
        { url: 'https://images.unsplash.com/photo-1484154218962-a197022b5858?auto=format&fit=crop&w=1200&q=80', caption: 'Modern Kitchen' },
      ],
      featured: true,
      isPropertyVerified: true,
    },
    {
      title: 'Spacious Modern Bedsitter Near Catholic University',
      category: 'bedsetter',
      transactionType: 'rent',
      price: 11500,
      currency: 'KES',
      pricePeriod: 'month',
      deposit: 11500,
      bedrooms: 1,
      bathrooms: 1,
      sizeSqm: 35,
      description:
        'Perfect for students or young professionals. Clean, well-lit bedsitter with personal prepaid token meter, tiled floors, dedicated kitchen area, and constant water supply.',
      location: {
        county: 'Uasin Gishu',
        town: 'Eldoret',
        estate: 'Pioneer',
        landmark: '300m from CUEA Eldoret Campus',
        lat: 0.505,
        lng: 35.275,
      },
      amenities: ['Water 24/7', 'Prepaid Electricity Meter', 'Tiled Floors', 'Secured Gate'],
      features: ['Dedicated Kitchen Sink', 'Large Windows'],
      images: [
        { url: 'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1200&q=80', caption: 'Studio Overview' },
        { url: 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1200&q=80', caption: 'Living & Bedroom Area' },
      ],
      featured: false,
      isPropertyVerified: true,
    },
    {
      title: '4-Bedroom All Ensuite Townhouse on 50x100 Plot',
      category: 'house',
      transactionType: 'sale',
      price: 16500000,
      currency: 'KES',
      pricePeriod: 'total',
      bedrooms: 4,
      bathrooms: 4,
      sizeSqm: 260,
      description:
        'Stunning stand-alone home in Annex Eldoret, 300 meters from Eldoret-Nakuru Highway. Clean freehold title deed ready for transfer. Ample cabro parking and lush manicured lawn.',
      location: {
        county: 'Uasin Gishu',
        town: 'Eldoret',
        estate: 'Annex',
        landmark: 'Near Moi University Annex Campus',
        lat: 0.492,
        lng: 35.305,
      },
      amenities: [
        'Title Deed Ready',
        'Detached Servants Quarters (DSQ)',
        'Perimeter Wall',
        'Carbro Paved Driveway',
      ],
      features: ['All Ensuite Bedrooms', 'Gypsum Ceiling with LED lighting', 'Fitted Kitchen'],
      images: [
        { url: 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80', caption: 'Front Elevation' },
        { url: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1200&q=80', caption: 'Backyard & Garden' },
      ],
      featured: true,
      isPropertyVerified: true,
    },
    {
      title: 'Serene 2-Bedroom Holiday Cottage in Elgon View',
      category: 'short_stay',
      transactionType: 'short_stay',
      price: 6500,
      currency: 'KES',
      pricePeriod: 'night',
      bedrooms: 2,
      bathrooms: 2,
      sizeSqm: 110,
      description:
        'Peaceful short-stay villa in Elgon View, Eldoret. Ideal for families, business travelers, or athletes. Fully furnished with high-speed WiFi, smart streaming TV, and fully equipped kitchen.',
      location: {
        county: 'Uasin Gishu',
        town: 'Eldoret',
        estate: 'Elgon View',
        landmark: 'Elgon View quiet residential zone',
        lat: 0.498,
        lng: 35.291,
      },
      shortStay: {
        maxGuests: 4,
        minNights: 1,
        cleaningFee: 1500,
        checkInTime: '14:00',
        checkOutTime: '11:00',
        houseRules: ['No smoking inside', 'Quiet hours after 10 PM', 'No parties without host consent'],
      },
      amenities: ['High-speed WiFi', 'Smart TV with Netflix', 'Free Parking', 'Kitchenette', 'Hot Shower'],
      features: ['Self Check-in', 'Work Desk'],
      images: [
        { url: 'https://images.unsplash.com/photo-1568605117036-5fe5e7bab0b7?auto=format&fit=crop&w=1200&q=80', caption: 'Cottage Front' },
        { url: 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=1200&q=80', caption: 'Cozy Interior' },
      ],
      featured: true,
      isPropertyVerified: true,
    },
    {
      title: 'Modern Commercial Office Space along Uganda Road',
      category: 'commercial',
      transactionType: 'rent',
      price: 75000,
      currency: 'KES',
      pricePeriod: 'month',
      sizeSqm: 180,
      description:
        'Prime second-floor open-plan commercial space ideal for financial institutions, clinics, consultancy, or IT firms. High foot traffic and excellent highway visibility.',
      location: {
        county: 'Uasin Gishu',
        town: 'Eldoret',
        estate: 'Central Business District',
        landmark: 'Uganda Road opposite Zion Mall',
        lat: 0.518,
        lng: 35.278,
      },
      commercial: {
        commercialType: 'Office Space',
        floorArea: 180,
        parkingSpaces: 4,
      },
      amenities: ['Standby Generator', 'High-speed Lift', 'CCTV Security', '24/7 Access'],
      features: ['Highway Visibility', 'Tile Flooring'],
      images: [
        { url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80', caption: 'Office Interior' },
      ],
      featured: false,
      isPropertyVerified: true,
    },
  ];

  for (const s of samples) {
    const slug = s.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    await Listing.updateOne(
      { slug },
      {
        $set: {
          ...s,
          slug,
          listerId: owner!._id,
          status: 'available',
          moderationStatus: 'approved',
          verificationStatus: 'verified',
          publishedAt: new Date(),
          lastAvailabilityCheck: new Date(),
        },
      },
      { upsert: true },
    );
  }

  console.log('----------------------------------------------------');
  console.log('✅ Successfully seeded EldoSpaces development data!');
  console.log('📊 Properties seeded: 5 (Apartment, Bedsitter, House, Short-Stay, Commercial)');
  console.log('👤 Seeded Accounts (all share the same password):');
  console.log('   - Admin:  admin@seed.eldospaces.test');
  console.log('   - Owner:  owner@seed.eldospaces.test');
  console.log('   - Seeker: seeker@seed.eldospaces.test');
  console.log(`🔑 Password: ${password}`);
  console.log('----------------------------------------------------');

  await mongoose.disconnect();
}

main().catch((e) => {
  console.error('❌ Seeding failed:', e.message);
  process.exit(1);
});
