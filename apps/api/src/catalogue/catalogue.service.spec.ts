import { BadRequestException, ConflictException } from '@nestjs/common';
import { AttributeDataType, BrandStatus, CategoryStatus, ProductStatus } from '@prisma/client';
import { CategoriesService } from './categories.service';
import { ProductsService } from './products.service';

describe('Catalogue Services (Unit)', () => {
  describe('CategoriesService', () => {
    it('rejects self-parenting on updateCategory', async () => {
      const tx = {
        category: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'cat_1',
            name: 'Laptops',
            slug: 'laptops',
            description: null,
            parentId: null,
            status: CategoryStatus.ACTIVE,
            sortOrder: 10,
            archivedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
        },
      };
      const prisma = {
        $transaction: jest.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      };

      const service = new CategoriesService(prisma as never);
      await expect(
        service.updateCategory('admin_1', 'cat_1', { parentId: 'cat_1' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects circular hierarchy on updateCategory', async () => {
      const findUnique = jest
        .fn()
        // existing category (cat_root)
        .mockResolvedValueOnce({
          id: 'cat_root',
          name: 'Computers',
          slug: 'computers',
          description: null,
          parentId: null,
          status: CategoryStatus.ACTIVE,
          sortOrder: 10,
          archivedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        // target parent (cat_child) whose parentId is cat_root
        .mockResolvedValueOnce({
          id: 'cat_child',
          parentId: 'cat_root',
          status: CategoryStatus.ACTIVE,
          _count: { products: 0 },
        });

      const prisma = {
        $transaction: jest.fn((cb: (t: { category: { findUnique: typeof findUnique } }) => Promise<unknown>) =>
          cb({ category: { findUnique } }),
        ),
      };

      const service = new CategoriesService(prisma as never);
      await expect(
        service.updateCategory('admin_1', 'cat_root', { parentId: 'cat_child' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects archiving a category that has non-archived products', async () => {
      const tx = {
        category: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'cat_1',
            name: 'Laptops',
            slug: 'laptops',
            description: null,
            parentId: null,
            status: CategoryStatus.ACTIVE,
            sortOrder: 10,
            archivedAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          }),
          count: jest.fn().mockResolvedValue(0),
        },
        product: {
          count: jest.fn().mockResolvedValue(2),
        },
      };
      const prisma = {
        $transaction: jest.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      };

      const service = new CategoriesService(prisma as never);
      await expect(service.archiveCategory('admin_1', 'cat_1')).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('ProductsService', () => {
    it('rejects publishing an archived product', async () => {
      const tx = {
        product: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'prod_1',
            status: ProductStatus.ARCHIVED,
            specifications: [],
          }),
        },
      };
      const prisma = {
        $transaction: jest.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      };

      const service = new ProductsService(prisma as never);
      await expect(service.publishProduct('admin_1', 'prod_1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects invalid specification data types on createProduct', async () => {
      const tx = {
        category: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'cat_laptops',
            status: CategoryStatus.ACTIVE,
            _count: { children: 0 },
          }),
        },
        brand: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'brand_lenovo',
            name: 'Lenovo',
            status: BrandStatus.ACTIVE,
          }),
        },
        product: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        categoryAttributeDefinition: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'attr_ram',
              key: 'ram_gb',
              dataType: AttributeDataType.NUMBER,
              allowedValues: null,
            },
          ]),
        },
      };
      const prisma = {
        $transaction: jest.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      };

      const service = new ProductsService(prisma as never);
      await expect(
        service.createProduct('admin_1', {
          name: 'ThinkPad T14 Gen 5',
          description: 'Enterprise 14-inch business laptop.',
          brandId: 'brand_lenovo',
          model: 'ThinkPad T14 Gen 5',
          categoryId: 'cat_laptops',
          specifications: [{ key: 'ram_gb', value: 'sixteen' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
