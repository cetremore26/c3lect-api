import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InventarioService } from '../../application/inventario.service';
import { JwtAuthGuard } from '../../../../shared/infrastructure/http/auth/jwt-auth.guard';
import { RolesGuard } from '../../../../shared/infrastructure/http/auth/roles.guard';
import { Roles } from '../../../../shared/infrastructure/http/auth/roles.decorator';
import { CurrentUser } from '../../../../shared/infrastructure/http/auth/current-user.decorator';

@ApiTags('Inventario')
@Controller('inventario')
export class InventarioController {
  constructor(private readonly inventarioService: InventarioService) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Ver inventario maestro con stock y capital (ADMIN)',
  })
  findAll() {
    return this.inventarioService.findAll();
  }

  @Get('productos-sin-conectar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Productos del catálogo sin fila de inventario para su modelo y estilo (ADMIN)',
    description:
      'motivo: no-rastreado (el modelo no está en inventario: una venta web no descuenta stock ni registra la venta) o falta-estilo (el modelo está, pero no ese estilo: el pedido se rechaza por falta de stock).',
  })
  productosSinConectar() {
    return this.inventarioService.productosSinConectar();
  }

  @Get('stock')
  @ApiOperation({
    summary:
      'Stock disponible por modelo (público) — usado para limitar cantidad en el carrito',
  })
  stockPublico() {
    return this.inventarioService.stockPublico();
  }

  @Post('seed')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth()
  @ApiOperation({
    summary:
      'Poblar inventario_maestro y calculo_precios desde purchases históricas (ADMIN)',
  })
  seed(@CurrentUser() user: { id: string }) {
    return this.inventarioService.seed(user.id);
  }
}
