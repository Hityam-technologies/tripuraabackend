const fs = require('fs');
const { loadEnv } = require('../config/env');
const { connectDb, disconnectDb } = require('../config/db');
const Saree = require('../models/Saree');
const { uploadFile } = require('../services/media.service');

const PHOTO = process.argv[2];

async function main() {
  if (!PHOTO || !fs.existsSync(PHOTO)) {
    throw new Error('Pass the saree photo path.');
  }
  loadEnv();
  await connectDb();
  const uploaded = await uploadFile(fs.readFileSync(PHOTO), 'teal-aqua-maroon-silver.jpg', '/sarees', ['saree', 'teal']);
  const image = {
    url: uploaded.url,
    key: uploaded.key || '',
    sortOrder: 0,
    isPrimary: true,
  };
  await Saree.updateOne(
    { id: 'saree-47' },
    {
      $set: {
        id: 'saree-47',
        slug: 'teal-aqua-maroon-silver',
        category: 'sarees',
        brand: 'Tripuraa Sangrahah',
        title: 'Teal Aqua • Maroon Silver Saree',
        price: 0,
        mrp: 0,
        weave: 'Gold Leaf',
        fabric: 'Silk',
        zari: 'Silver-Gold Zari',
        origin: '',
        colorTheme: 'teal',
        description: 'Teal freshness, maroon depth, silver shine.',
        productCode: 'TSTAMSSR',
        codeParts: 'TS • TA • MS • SR',
        collectionLine: 'HERITAGE • ELEGANCE • HANDLOOM',
        body: 'Bright teal sea-green aqua silk with tiny gold dot texture and large spaced gold leaf mango butis',
        border: 'Wide maroon with silver-gold zari floral vine and plain silver-gold band',
        pallu: 'Teal with maroon silver border',
        blouse: 'Maroon blouse with silver zari',
        features: [
          { key: 'Body', value: 'Bright teal sea-green aqua silk with tiny gold dot texture and large spaced gold leaf mango butis' },
          { key: 'Border', value: 'Wide maroon with silver-gold zari floral vine and plain silver-gold band' },
          { key: 'Pallu', value: 'Teal with maroon silver border' },
          { key: 'Blouse', value: 'Maroon blouse with silver zari' },
        ],
        bookingTitle: 'Heritage Saree — Sangrahah Collection',
        codeLegend: 'Tripuraa Sangrahah • Teal Aqua • Maroon Silver • Saree',
        footerLine: 'Tripuraa Sangrahah • Heritage Sarees • Custom Lehenga for Girls',
        stockStatus: 'In Stock',
        stockQuantity: 1,
        isFeatured: false,
        isActive: true,
        deletedAt: null,
        flatImageUrl: image.url,
        defaultTryOnImageUrl: image.url,
        images: [image],
      },
    },
    { upsert: true },
  );
  console.log(image.url);
  await disconnectDb();
  process.exit(0);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
