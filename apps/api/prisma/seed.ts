import { BrandStatus, CategoryStatus, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface SeedCategoryNode {
  name: string;
  slug: string;
  sortOrder: number;
  children?: Array<{ name: string; slug: string; sortOrder: number }>;
}

const INITIAL_CATEGORIES: SeedCategoryNode[] = [
  {
    name: 'Computers',
    slug: 'computers',
    sortOrder: 10,
    children: [
      { name: 'Laptops', slug: 'laptops', sortOrder: 10 },
      { name: 'Desktop Computers', slug: 'desktop-computers', sortOrder: 20 },
      { name: 'Workstations', slug: 'workstations', sortOrder: 30 },
      { name: 'Mini PCs', slug: 'mini-pcs', sortOrder: 40 },
      { name: 'All-in-One Computers', slug: 'all-in-one-computers', sortOrder: 50 },
    ],
  },
  {
    name: 'Computer Components',
    slug: 'computer-components',
    sortOrder: 20,
    children: [
      { name: 'Processors', slug: 'processors', sortOrder: 10 },
      { name: 'Motherboards', slug: 'motherboards', sortOrder: 20 },
      { name: 'RAM', slug: 'ram', sortOrder: 30 },
      { name: 'Graphics Cards', slug: 'graphics-cards', sortOrder: 40 },
      { name: 'Storage Drives', slug: 'storage-drives', sortOrder: 50 },
      { name: 'Power Supplies', slug: 'power-supplies', sortOrder: 60 },
      { name: 'PC Cases', slug: 'pc-cases', sortOrder: 70 },
      { name: 'Cooling Systems', slug: 'cooling-systems', sortOrder: 80 },
    ],
  },
  {
    name: 'Monitors and Displays',
    slug: 'monitors-and-displays',
    sortOrder: 30,
    children: [
      { name: 'Computer Monitors', slug: 'computer-monitors', sortOrder: 10 },
      { name: 'Professional Displays', slug: 'professional-displays', sortOrder: 20 },
      { name: 'Portable Monitors', slug: 'portable-monitors', sortOrder: 30 },
    ],
  },
  {
    name: 'Networking',
    slug: 'networking',
    sortOrder: 40,
    children: [
      { name: 'Routers', slug: 'routers', sortOrder: 10 },
      { name: 'Switches', slug: 'switches', sortOrder: 20 },
      { name: 'Access Points', slug: 'access-points', sortOrder: 30 },
      { name: 'Network Adapters', slug: 'network-adapters', sortOrder: 40 },
      { name: 'Networking Accessories', slug: 'networking-accessories', sortOrder: 50 },
    ],
  },
  {
    name: 'Peripherals and Accessories',
    slug: 'peripherals-and-accessories',
    sortOrder: 50,
    children: [
      { name: 'Keyboards', slug: 'keyboards', sortOrder: 10 },
      { name: 'Mice', slug: 'mice', sortOrder: 20 },
      { name: 'Webcams', slug: 'webcams', sortOrder: 30 },
      { name: 'Headsets', slug: 'headsets', sortOrder: 40 },
      { name: 'Speakers', slug: 'speakers', sortOrder: 50 },
      { name: 'USB Hubs', slug: 'usb-hubs', sortOrder: 60 },
      { name: 'Docking Stations', slug: 'docking-stations', sortOrder: 70 },
    ],
  },
  {
    name: 'Printers and Scanners',
    slug: 'printers-and-scanners',
    sortOrder: 60,
    children: [
      { name: 'Printers', slug: 'printers', sortOrder: 10 },
      { name: 'Scanners', slug: 'scanners', sortOrder: 20 },
      { name: 'Multifunction Printers', slug: 'multifunction-printers', sortOrder: 30 },
      { name: 'Printer Supplies', slug: 'printer-supplies', sortOrder: 40 },
    ],
  },
  {
    name: 'Servers and Storage',
    slug: 'servers-and-storage',
    sortOrder: 70,
    children: [
      { name: 'Servers', slug: 'servers', sortOrder: 10 },
      { name: 'NAS Devices', slug: 'nas-devices', sortOrder: 20 },
      { name: 'Enterprise Storage', slug: 'enterprise-storage', sortOrder: 30 },
      { name: 'Server Components', slug: 'server-components', sortOrder: 40 },
    ],
  },
  {
    name: 'Software and Licensing',
    slug: 'software-and-licensing',
    sortOrder: 80,
    children: [
      { name: 'Operating Systems', slug: 'operating-systems', sortOrder: 10 },
      { name: 'Productivity Software', slug: 'productivity-software', sortOrder: 20 },
      { name: 'Security Software', slug: 'security-software', sortOrder: 30 },
      { name: 'Software Licences', slug: 'software-licences', sortOrder: 40 },
    ],
  },
  {
    name: 'Power and Backup',
    slug: 'power-and-backup',
    sortOrder: 90,
    children: [
      { name: 'UPS Systems', slug: 'ups-systems', sortOrder: 10 },
      { name: 'Power Protection', slug: 'power-protection', sortOrder: 20 },
      { name: 'Backup Power Accessories', slug: 'backup-power-accessories', sortOrder: 30 },
    ],
  },
];

const INITIAL_BRANDS = [
  'Lenovo',
  'HP',
  'Dell',
  'Apple',
  'Asus',
  'Acer',
  'LG',
  'Samsung',
  'Ubiquiti',
  'MikroTik',
  'TP-Link',
  'Cisco',
  'Epson',
  'Canon',
  'APC',
  'Logitech',
  'Synology',
];

/**
 * Safe, idempotent seed: inserts initial categories and brands only if their slug
 * does not already exist. Never overwrites administrator-modified records.
 */
async function main() {
  let categoriesCreated = 0;
  for (const root of INITIAL_CATEGORIES) {
    let parent = await prisma.category.findUnique({
      where: { slug: root.slug },
      select: { id: true },
    });
    if (!parent) {
      parent = await prisma.category.create({
        data: {
          name: root.name,
          slug: root.slug,
          status: CategoryStatus.ACTIVE,
          sortOrder: root.sortOrder,
        },
        select: { id: true },
      });
      categoriesCreated++;
    }

    for (const child of root.children ?? []) {
      const existingChild = await prisma.category.findUnique({
        where: { slug: child.slug },
        select: { id: true },
      });
      if (!existingChild) {
        await prisma.category.create({
          data: {
            name: child.name,
            slug: child.slug,
            parentId: parent.id,
            status: CategoryStatus.ACTIVE,
            sortOrder: child.sortOrder,
          },
        });
        categoriesCreated++;
      }
    }
  }

  let brandsCreated = 0;
  for (const name of INITIAL_BRANDS) {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const normalizedName = name.trim().toLowerCase();
    const existing = await prisma.brand.findFirst({
      where: { OR: [{ slug }, { normalizedName }] },
      select: { id: true },
    });
    if (!existing) {
      await prisma.brand.create({
        data: {
          name,
          normalizedName,
          slug,
          status: BrandStatus.ACTIVE,
        },
      });
      brandsCreated++;
    }
  }

  console.log(
    `Phase 3.3 seed complete: ${categoriesCreated} categories created, ${brandsCreated} brands created.`,
  );
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
