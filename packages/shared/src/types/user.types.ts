import { Role } from '../constants/roles';
import { UserStatus } from '../constants/status';

export interface User {
    $id: string;
    tenantId: string;
    role: Role;
    email: string;
    name: string;
    department?: string;
    status: UserStatus;
    $createdAt: string;
}

export interface CreateUserInput {
    tenantId: string;
    role: Role;
    email: string;
    name: string;
    password: string;
    department?: string;
}

export interface Student {
    $id: string;                     // custom ID = student PRN / registration number
    name: string;
    email: string;
    department: string | { $id: string; departmentName?: string; [key: string]: unknown }; // relationship (many-to-one)
    enrollmentYear: number;
    phoneNumber: string;
    address: string;
    colleges: string | { $id: string; name?: string; [key: string]: unknown }; // relationship (many-to-one)
    $createdAt: string;
    $updatedAt: string;
}

export interface CreateStudentInput {
    studentId: string;               // used as $id (document ID) and Appwrite Auth userId
    password: string;                // used to create Appwrite Auth user (NOT stored in DB)
    name: string;
    email: string;
    department: string;              // department document ID
    enrollmentYear: number;
    phoneNumber: string;
    address: string;
}

export interface BulkCreateStudentInput {
    students: CreateStudentInput[];
}

export interface UpdateStudentInput {
    department?: string;
    enrollmentYear?: number;
    phoneNumber?: string;
    address?: string;
}
