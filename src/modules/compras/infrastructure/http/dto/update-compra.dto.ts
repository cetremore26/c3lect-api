import type { CompraCambios } from '../../../domain/compras.util';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { CategoriaCompra } from './create-compra.dto';

export class UpdateCompraDto implements CompraCambios {
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  fecha?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  marca?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  modelo?: string;

  @ApiPropertyOptional({ description: 'Estilo (variante) de la compra' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  estilo?: string;

  @ApiPropertyOptional({
    description:
      'Estilo de las unidades que el modelo ya tenía sin estilo; se pide al agregar un estilo nuevo',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  estiloExistente?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  cantidad?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  costoUnitario?: number;

  @ApiPropertyOptional({ enum: CategoriaCompra })
  @IsOptional()
  @IsEnum(CategoriaCompra)
  categoria?: CategoriaCompra;
}
