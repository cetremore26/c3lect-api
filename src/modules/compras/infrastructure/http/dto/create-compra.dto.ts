import type { CreateCompraCommand } from '../../../application/compras.service';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export enum CategoriaCompra {
  Reloj = 'Reloj',
  Perfume = 'Perfume',
  Accesorio = 'Accesorio',
}

export class CreateCompraDto implements CreateCompraCommand {
  @ApiProperty({ example: '2026-06-15' })
  @IsDateString()
  fecha: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  marca: string;

  @ApiProperty()
  @IsString()
  @MaxLength(150)
  modelo: string;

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

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  cantidad: number;

  @ApiProperty()
  @IsInt()
  @Min(0)
  costoUnitario: number;

  @ApiProperty({ enum: CategoriaCompra })
  @IsEnum(CategoriaCompra)
  categoria: CategoriaCompra;
}
