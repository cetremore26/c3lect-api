import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_FILAS_IMPORTACION } from '../../../../../shared/domain/importacion.util';
import {
  FilaVentaImport,
  FUENTES_VENTA,
} from '../../../domain/importar-ventas.util';

export class FilaVentaImportDto implements FilaVentaImport {
  @ApiProperty({ example: '2026-10-26' })
  @IsDateString()
  fecha: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  cliente: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  celular?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  marca: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  modelo: string;

  @ApiProperty({ description: 'Estilo (variante); puede venir vacío' })
  @IsString()
  @MaxLength(150)
  estilo: string;

  @ApiProperty({ description: '0 para Uso Personal' })
  @IsInt()
  @Min(0)
  precioVenta: number;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Si falta, se toma el costo de la app',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  costoProducto?: number | null;

  @ApiProperty({ default: 0 })
  @IsInt()
  @Min(0)
  costoEnvio: number;

  @ApiProperty({ description: 'Abono o pago recibido' })
  @IsInt()
  @Min(0)
  abono: number;

  @ApiPropertyOptional({ nullable: true, enum: FUENTES_VENTA })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  fuente?: string | null;

  @ApiProperty({ enum: ['Pagado', 'Abonado', 'Pendiente', 'Uso Personal'] })
  @IsString()
  @MaxLength(50)
  estado: string;
}

export class ImportarVentasDto {
  @ApiProperty({ type: [FilaVentaImportDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FILAS_IMPORTACION)
  @ValidateNested({ each: true })
  @Type(() => FilaVentaImportDto)
  filas: FilaVentaImportDto[];
}

export class ConfirmarImportacionVentasDto extends ImportarVentasDto {
  @ApiProperty({
    type: [Number],
    description: 'Índices (desde 0) de las filas a registrar',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FILAS_IMPORTACION)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  incluidas: number[];
}
